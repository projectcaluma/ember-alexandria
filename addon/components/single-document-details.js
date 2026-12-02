import { action } from "@ember/object";
import { service } from "@ember/service";
import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { task, timeout } from "ember-concurrency";
import { DateTime } from "luxon";
import QRCode from "qrcode";
import { trackedFunction } from "reactiveweb/function";
import { localCopy } from "tracked-toolbox";

import { ErrorHandler } from "ember-alexandria/utils/error-handler";

const SIGNATURE_POLL_INTERVAL = 3000;

export default class SingleDocumentDetailsComponent extends Component {
  @service("alexandria-documents") documents;
  @service("alexandria-config") config;
  @service("alexandria-side-panel") sidePanel;
  @service intl;
  @service store;
  @service fetch;
  @service notification;

  @tracked editTitle = false;
  @tracked editDescription = false;
  @tracked editDate = false;
  @tracked validTitle = true;
  @tracked signDialogVisible = false;
  @tracked signatureRequest = null;
  @tracked pendingReplacement = null;
  @localCopy("args.document.title") title;
  @localCopy("args.document.description") description;

  originalFilename = trackedFunction(this, async () => {
    if (!this.config.enableOriginalDocumentFilename) {
      return false;
    }

    return (await this.args.document.files)
      .filter((f) => f.variant === "original")
      .sort((a, b) => {
        return new Date(b.createdAt) - new Date(a.createdAt);
      })
      .pop()?.name;
  });

  // Signatures of all versions (visible to everyone who sees the document)
  // and the user's own signature requests (others are not visible).
  signatureHistory = trackedFunction(this, async () => {
    if (!this.config.enableSignatures) {
      return { signatures: [], requests: [] };
    }
    const filter = { document: this.args.document.id };
    const [signatures, requests] = await Promise.all([
      this.store.query("signature", { filter }),
      this.store.query("signature-request", { filter }),
    ]);
    // e.g. after a reload while waiting for the confirmation
    const running = [...requests].find((request) => request.isActive);
    if (running && !this.signDocument.isRunning) {
      this.resumePolling.perform(running);
    }
    return { signatures: [...signatures], requests: [...requests] };
  });

  // Keeps polling a running request of the user without the dialog, so the
  // result is shown right away instead of after the cleanup task
  resumePolling = task({ drop: true }, async (request) => {
    try {
      while (request.isActive) {
        // eslint-disable-next-line no-await-in-loop
        await timeout(SIGNATURE_POLL_INTERVAL);
        // eslint-disable-next-line no-await-in-loop
        await request.reload();
      }
      await this.finishSignature(request.status);
    } catch (error) {
      new ErrorHandler(this, error).notify("alexandria.errors.sign-document");
      // The request may have ended in the meantime (e.g. `failed`)
      await this.refreshSignaturesQuietly();
    }
  });

  // Reload everything a signature action changes: the new version, the
  // document flags (`is-signed`, `is-stamped`) and the history
  async refreshSignatures() {
    await this.args.document.reload();
    await this.args.document.hasMany("files").reload();
    await this.signatureHistory.retry();
  }

  // After an error, the reload must not replace the error shown to the user
  async refreshSignaturesQuietly() {
    try {
      await this.refreshSignatures();
    } catch (error) {
      console.error(error);
    }
  }

  get signatures() {
    return this.signatureHistory.value?.signatures ?? [];
  }

  // The user's signature requests, the running one also before the history
  // is reloaded
  get requests() {
    const requests = this.signatureHistory.value?.requests ?? [];
    const running = this.signatureRequest;
    return running && !running.isNew && !requests.includes(running)
      ? [...requests, running]
      : requests;
  }

  historyFiles = trackedFunction(this, async () => {
    const files = await this.args.document.files;
    return [...(files ?? [])].filter((file) => file.variant === "original");
  });

  // Log of the document, newest first: versions with the signatures they
  // contain and the user's signature requests as events of their own
  get historyEntries() {
    const files = this.historyFiles.value ?? [];
    const versions = files.map((file) => ({
      isVersion: true,
      createdAt: file.createdAt,
      file,
      signatures: this.signatures.filter(
        (signature) => signature.historyFileId === file.id,
      ),
    }));
    const requests = this.requests.map((request) => ({
      isVersion: false,
      createdAt: request.createdAt,
      request,
      // The version it was started on
      file: files.find((file) => file.id === request.fileId),
    }));
    return [...versions, ...requests].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    );
  }

  // Signatures still contained in the latest file
  get currentSignatures() {
    return this.signatures.filter((signature) => signature.isCurrent);
  }

  // e.g. a registration link that has to be opened on the phone
  actionUrlQrCode = trackedFunction(this, async () => {
    const url = this.signatureRequest?.actionUrl;
    return url ? QRCode.toDataURL(url, { quality: 1 }) : null;
  });

  get locale() {
    return this.intl.primaryLocale.split("-")[0];
  }

  get dateFormat() {
    const defaultFormat = "m/d/Y";
    const formats = { de: "d.m.Y", fr: "d.m.Y", en: defaultFormat };

    return formats[this.locale] ?? defaultFormat;
  }

  get displayWebDAVButton() {
    return (
      this.config.enableWebDAV &&
      this.config.allowedWebDAVMimeTypes.includes(
        this.args.document.latestFile?.value?.mimeType,
      )
    );
  }

  get displayConvertButton() {
    return (
      this.config.enablePDFConversion &&
      [
        "application/vnd.oasis.opendocument.text",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ].includes(this.args.document.latestFile?.value?.mimeType)
    );
  }

  @action updateDocumentTitle({ target: { value: title } }) {
    this.validTitle = Boolean(title);
    this.title = title;
  }

  @action updateDocumentDescription({ target: { value: description } }) {
    this.description = description;
  }

  @action async updateDate([date]) {
    this.args.document.date = date
      ? DateTime.fromJSDate(date).toISODate()
      : null;
    await this.saveDocument.perform();
  }

  @action toggle(name) {
    this[name] = !this[name];
    // cancel editing
    if (name === "editTitle" && !this.editTitle) {
      this.title = this.args.document.title;
    } else if (name === "editDescription" && !this.editDescription) {
      this.description = this.args.document.description;
    }
    if (this[name]) {
      this.documents.disableShortcuts();
    } else {
      this.documents.enableShortcuts();
    }
  }

  @action resetState() {
    this.editTitle = false;
    this.validTitle = true;
    this.editDescription = false;
    this.editDate = false;
    this.documents.enableShortcuts();
  }

  saveDocument = task({ restartable: true }, async (event) => {
    event?.preventDefault();
    try {
      this.args.document.title = this.title;
      this.args.document.description = this.description;
      await this.args.document.save();
      this.resetState();
      this.notification.success(this.intl.t("alexandria.success.update"));
    } catch (error) {
      this.args.document.rollbackAttributes();
      new ErrorHandler(this, error).notify("alexandria.errors.update");
    }
  });

  // A new version unrelated to signatures invalidates the current ones
  get replaceInvalidatesSignatures() {
    return (
      this.config.enableSignatures &&
      (this.args.document.isSigned || this.args.document.isStamped)
    );
  }

  @action selectReplacement(event) {
    const [file] = event.target.files;
    // Allow selecting the same file again after cancelling
    event.target.value = "";
    if (!file) {
      return;
    }

    if (this.replaceInvalidatesSignatures) {
      // Confirmed in the dialog
      this.pendingReplacement = file;
      return;
    }

    this.uploadReplacement.perform(file);
  }

  @action confirmReplacement() {
    const file = this.pendingReplacement;
    this.pendingReplacement = null;
    this.uploadReplacement.perform(file);
  }

  @action cancelReplacement() {
    this.pendingReplacement = null;
  }

  uploadReplacement = task({ drop: true }, async (file) => {
    try {
      await this.documents.replace(this.args.document, file);

      if (this.config.enableSignatures) {
        // `is-signed`, `is-stamped` and `is-current` changed
        await this.refreshSignatures();
      }
    } catch (error) {
      new ErrorHandler(this, error).notify(
        "alexandria.errors.replace-document",
      );
    }
  });

  convertDocument = task({ drop: true }, async (event) => {
    event?.preventDefault();
    try {
      const modelName = "document";
      const adapter = this.store.adapterFor(modelName);
      const url = adapter.buildURL(modelName, this.args.document.id);
      await this.fetch.fetch(`${url}/convert`, {
        method: "POST",
      });

      this.args.refreshDocumentList();

      this.notification.success(this.intl.t("alexandria.success.convert-pdf"));
    } catch (error) {
      new ErrorHandler(this, error).notify("alexandria.errors.convert-pdf");
    }
  });

  openWebDAV = task({ drop: true }, async (event) => {
    event?.preventDefault();
    try {
      const modelName = "document";
      const adapter = this.store.adapterFor(modelName);
      let url = adapter.buildURL(modelName, this.args.document.id);
      url = url.replace("/documents", "/webdav");
      const response = await this.fetch.fetch(url);

      const webdavUrl = (await response.json()).data.attributes["webdav-url"];

      if (!webdavUrl) {
        throw new Error(this.intl.t("alexandria.errors.open-webdav"));
      }

      window.open(webdavUrl, "_blank");
    } catch (error) {
      new ErrorHandler(this, error).notify("alexandria.errors.open-webdav");
    }
  });

  copyDocument = task({ drop: true }, async (event) => {
    event?.preventDefault();
    try {
      const result = await this.documents.copy([this.args.document.id]);
      if (result.filter((r) => r === true).length > 0) {
        await this.args.refreshDocumentList();
        this.notification.success(
          this.intl.t("alexandria.success.copy-document", { count: 1 }),
        );
      }
    } catch (error) {
      new ErrorHandler(this, error).notify("alexandria.errors.copy-document", {
        count: 1,
      });
    }
  });

  @action hideSignDialog() {
    // Stops polling only, the backend cleans up after the timeout
    this.signDocument.cancelAll();
    this.resetSignDialog();
  }

  resetSignDialog() {
    this.signDialogVisible = false;
    this.signatureRequest = null;
  }

  // Shows the result of a finished request and reloads what it changed
  async finishSignature(status) {
    // Finished in any way: the history and, if done, the versions changed
    await this.refreshSignatures();
    if (status === "done") {
      await this.args.refreshDocumentList?.();
      this.resetSignDialog();
      this.notification.success(this.intl.t("alexandria.success.sign"));
    } else if (status !== "registration_required") {
      // registration_required keeps the dialog open to show the link
      this.resetSignDialog();
      this.notification.danger(this.intl.t(`alexandria.errors.sign-${status}`));
    }
  }

  signDocument = task({ drop: true }, async (event) => {
    event?.preventDefault();
    // The dialog polls from here on
    this.resumePolling.cancelAll();
    try {
      const file = this.args.document.latestFile.value;

      // The backend returns the user's active request for the file instead
      // of creating a new one. Reuse it if it is already in the store, a new
      // record with the same id would fail.
      const existing = this.store
        .peekAll("signature-request")
        .find((r) => r.isActive && r.belongsTo("file").id() === file.id);

      if (existing) {
        await existing.reload();
      }

      if (existing?.isActive) {
        this.signatureRequest = existing;
      } else {
        this.signatureRequest = this.store.createRecord("signature-request", {
          file,
          kind: "signature",
        });
        await this.signatureRequest.save();
      }

      this.signDialogVisible = true;

      // Every reload makes the backend check the state at the provider
      while (this.signatureRequest.isActive) {
        // eslint-disable-next-line no-await-in-loop
        await timeout(SIGNATURE_POLL_INTERVAL);
        // eslint-disable-next-line no-await-in-loop
        await this.signatureRequest.reload();
      }

      await this.finishSignature(this.signatureRequest.status);
    } catch (error) {
      this.signatureRequest?.rollbackAttributes();
      this.resetSignDialog();
      new ErrorHandler(this, error).notify("alexandria.errors.sign-document");
      // The request may have been created and ended (e.g. `failed`)
      await this.refreshSignaturesQuietly();
    }
  });
}

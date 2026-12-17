import { action } from "@ember/object";
import { service } from "@ember/service";
import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { task } from "ember-concurrency";
import { DateTime } from "luxon";
import { trackedFunction } from "reactiveweb/function";
import { localCopy } from "tracked-toolbox";

import { ErrorHandler } from "ember-alexandria/utils/error-handler";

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
  // Shown in the history until it is reloaded
  @tracked startedRequest = null;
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
    return { signatures: [...signatures], requests: [...requests] };
  });

  // Reload everything a signature action changes: the new version, the
  // document flags (`is-signed`, `is-stamped`) and the history
  async refreshSignatures() {
    // Included, reloading the relationship fetches every file on its own
    await this.args.document.reload({ include: "files" });
    await this.signatureHistory.retry();
  }

  get signatures() {
    return this.signatureHistory.value?.signatures ?? [];
  }

  get requests() {
    const requests = this.signatureHistory.value?.requests ?? [];
    const started = this.startedRequest;
    return started && !requests.includes(started)
      ? [...requests, started]
      : requests;
  }

  get runningRequest() {
    return this.requests.find((request) => request.isActive);
  }

  historyFiles = trackedFunction(this, async () => {
    const files = await this.args.document.files;
    return [...(files ?? [])].filter((file) => file.variant === "original");
  });

  // Log of the document, newest first: versions with the signatures they
  // contain and the user's signature requests as events of their own
  get historyEntries() {
    const files = this.historyFiles.value ?? [];
    const versions = files.map((file) => {
      const signatures = this.signatures.filter(
        (signature) => signature.signedFileId === file.id,
      );
      return {
        isVersion: true,
        createdAt: file.createdAt,
        file,
        signatures,
        // Created by signing or stamping, otherwise e.g. replaced
        kind: signatures[0]?.kind,
      };
    });
    // A done request is shown by the version it created
    const requests = this.requests
      .filter((request) => request.status !== "done")
      // Started on the latest version at that time, the entry below it
      .map((request) => ({
        isVersion: false,
        createdAt: request.createdAt,
        request,
      }));
    return [...versions, ...requests].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    );
  }

  // Signatures still contained in the latest file
  get currentSignatures() {
    return this.signatures.filter((signature) => signature.isCurrent);
  }

  // The version which no longer contains the signatures (e.g. replaced),
  // the one right after the newest signed version
  get invalidatingVersion() {
    if (this.currentSignatures.length) {
      return null;
    }
    const versions = this.historyEntries.filter((entry) => entry.isVersion);
    const newestSigned = versions.findIndex((entry) => entry.kind);
    return newestSigned > 0 ? versions[newestSigned - 1].file : null;
  }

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

  @action showStartedRequest(request) {
    this.startedRequest = request;
  }

  // The document itself is already reloaded
  @action async refreshAfterSigning() {
    await this.signatureHistory.retry();
    this.startedRequest = null;
    await this.args.refreshDocumentList?.();
  }
}

import { action } from "@ember/object";
import { service } from "@ember/service";
import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { task, timeout } from "ember-concurrency";
import QRCode from "qrcode";
import { trackedFunction } from "reactiveweb/function";

import { ErrorHandler } from "ember-alexandria/utils/error-handler";

const POLL_INTERVAL = 3000;

export default class DocumentSignButtonComponent extends Component {
  @service("alexandria-config") config;
  @service intl;
  @service notification;
  @service store;

  @tracked dialogVisible = false;
  @tracked request = null;

  lastPolledRequest = null;

  get displayButton() {
    return (
      this.config.enableSignatures &&
      this.config.enableSignButton &&
      this.args.document.canSign
    );
  }

  // The legally required label and explanation of the signature level, a
  // host may translate further backends
  get hasSignatureLabel() {
    return this.intl.exists(
      `alexandria.esign.sign-label.${this.config.signatureBackend}`,
    );
  }

  // e.g. a registration link that has to be opened on the phone
  actionUrlQrCode = trackedFunction(this, async () => {
    const url = this.request?.actionUrl;
    return url ? QRCode.toDataURL(url, { quality: 1 }) : null;
  });

  // Polling goes on, the result is shown as notification
  @action hideDialog() {
    this.dialogVisible = false;
  }

  reset() {
    this.dialogVisible = false;
    this.request = null;
  }

  async refresh() {
    await this.args.document.reload({ include: "files" });
    await this.args.onFinish?.();
  }

  async handleError(error) {
    this.reset();
    new ErrorHandler(this, error).notify("alexandria.errors.sign-document");

    // The request may have ended in the meantime
    try {
      await this.refresh();
    } catch (refreshError) {
      console.error(refreshError);
    }
  }

  // e.g. after a page reload while waiting for the confirmation
  @action resumePolling() {
    const request = this.args.runningRequest;

    if (request && request !== this.lastPolledRequest) {
      this.poll.perform(request);
    }
  }

  // Every reload makes the backend check the state at the provider
  poll = task({ drop: true }, async (request) => {
    this.lastPolledRequest = request;

    try {
      while (request.isActive) {
        // eslint-disable-next-line no-await-in-loop
        await timeout(POLL_INTERVAL);
        // eslint-disable-next-line no-await-in-loop
        await request.reload();
      }
      await this.finish(request);
    } catch (error) {
      await this.handleError(error);
    }
  });

  async finish(request) {
    await this.refresh();

    if (request.status === "registration_required") {
      // The dialog shows the registration link, also if it was closed
      this.request = request;
      this.dialogVisible = true;
      return;
    }

    this.reset();

    if (request.status === "done") {
      this.notification.success(this.intl.t("alexandria.success.sign"));
    } else {
      this.notification.danger(
        this.intl.t(`alexandria.errors.sign-${request.status}`),
      );
    }
  }

  sign = task({ drop: true }, async (event) => {
    event?.preventDefault();
    try {
      const file = this.args.document.latestFile.value;

      // The backend returns the active request of the user instead of creating
      // a new one. A new record with the same id would fail.
      const existing = this.store
        .peekAll("signature-request")
        .find((r) => r.isActive && r.sourceFileId === file.id);

      if (existing) {
        await existing.reload();
      }

      if (existing?.isActive) {
        this.request = existing;
      } else {
        this.request = this.store.createRecord("signature-request", {
          sourceFile: file,
          kind: "signature",
        });
        await this.request.save();
        // An older request may still be polled, it already ended
        this.poll.cancelAll();
      }

      this.dialogVisible = true;
      this.args.onStart?.(this.request);
      this.poll.perform(this.request);
    } catch (error) {
      this.request?.rollbackAttributes();
      await this.handleError(error);
    }
  });
}

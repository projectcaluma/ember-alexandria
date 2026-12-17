import { action } from "@ember/object";
import { service } from "@ember/service";
import Component from "@glimmer/component";
import { tracked } from "@glimmer/tracking";
import { task } from "ember-concurrency";

export default class DocumentStampButtonComponent extends Component {
  @service("alexandria-documents") documents;
  @service("alexandria-config") config;

  @tracked dialogVisible = false;
  // Set when the dialog opens, stamping reloads the documents
  @tracked documentsToStamp = [];
  @tracked skippedCount = 0;

  // Documents already stamped are skipped
  get unstampedDocuments() {
    return this.args.documents.filter((doc) => !doc.isStamped);
  }

  get displayButton() {
    return (
      this.config.enableSignatures &&
      this.config.enableStampButton &&
      this.unstampedDocuments.some((doc) => doc.canStamp)
    );
  }

  get canStampAll() {
    return this.args.documents.every((doc) => doc.canStamp);
  }

  @action showDialog() {
    this.documentsToStamp = this.unstampedDocuments;
    this.skippedCount =
      this.args.documents.length - this.documentsToStamp.length;
    this.dialogVisible = true;
  }

  @action hideDialog() {
    this.dialogVisible = false;
  }

  stamp = task({ drop: true }, async () => {
    await this.documents.stamp(this.documentsToStamp);
    this.hideDialog();
    await this.args.onFinish?.();
  });
}

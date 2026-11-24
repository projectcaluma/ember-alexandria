import { service } from "@ember/service";
import Component from "@glimmer/component";

// Marks set by users and signatures created in alexandria
export default class DocumentMarksComponent extends Component {
  @service("alexandria-config") config;

  get signaturesEnabled() {
    return this.config.enableSignatures;
  }

  get hasContent() {
    return (
      this.args.document.marks.length ||
      (this.signaturesEnabled &&
        (this.args.document.isStamped || this.args.document.isSigned))
    );
  }

  // The mark for documents to be stamped turns green once stamped
  isStampedMark = (mark) =>
    this.signaturesEnabled &&
    mark.id === this.config.stampMark &&
    this.args.document.isStamped;
}

import Model, { attr, belongsTo } from "@ember-data/model";

import { displayType } from "ember-alexandria/utils/signature";

export default class SignatureModel extends Model {
  @attr kind; // signature or stamp
  @attr signatureType;
  @attr signerName;
  @attr signedAt;
  @attr signatureHash;
  @attr isCurrent; // false once the file changed unrelated to signatures

  @attr createdAt;
  @attr createdByUser;
  @attr createdByGroup;
  @attr modifiedAt;
  @attr modifiedByUser;
  @attr modifiedByGroup;

  @belongsTo("file", { inverse: null, async: true }) file;
  @belongsTo("signature-request", { inverse: null, async: true })
  signatureRequest;

  // Shown in the history like a finished signature request

  get status() {
    return "done";
  }

  get statusLabelClass() {
    return "uk-label-success";
  }

  get displayType() {
    return displayType(this);
  }

  // The version created by the signature
  get historyFileId() {
    return this.belongsTo("file").id();
  }
}

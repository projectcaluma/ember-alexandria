import Model, { attr, belongsTo, hasMany } from "@ember-data/model";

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

  @belongsTo("file", { inverse: null, async: true }) signedFile;
  @belongsTo("signature-request", { inverse: null, async: true })
  signatureRequest;
  @hasMany("file", { inverse: null, async: true })
  containingFiles;

  get displayType() {
    return displayType(this);
  }

  // The version created by the signature
  get signedFileId() {
    return this.belongsTo("signedFile").id();
  }
}

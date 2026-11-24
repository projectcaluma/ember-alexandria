import Model, { attr, belongsTo } from "@ember-data/model";

import { displayType } from "ember-alexandria/utils/signature";

// Statuses in which the backend still waits for the signature provider
export const ACTIVE_STATUSES = ["open", "requested"];

const STATUS_ICONS = {
  open: "clock",
  requested: "clock",
  registration_required: "user",
  // Checked once more at the provider
  expired: "future",
  timeout: "close-circle",
  rejected: "ban",
  outdated: "file-edit",
  failed: "warning",
  done: "check",
};

export default class SignatureRequestModel extends Model {
  @attr kind; // signature or stamp
  @attr signatureType;
  @attr status;
  @attr timeout;
  @attr actionUrl;
  @attr providerStatus;
  @attr isCurrent; // false once the file changed unrelated to signatures

  @attr createdAt;
  @attr createdByUser;
  @attr createdByGroup;
  @attr modifiedAt;
  @attr modifiedByUser;
  @attr modifiedByGroup;

  @belongsTo("file", { inverse: null, async: true }) sourceFile;

  get isActive() {
    return ACTIVE_STATUSES.includes(this.status);
  }

  get displayType() {
    return displayType(this);
  }

  // Without loading the file
  get sourceFileId() {
    return this.belongsTo("sourceFile").id();
  }

  // UIkit icon, the status text is shown on hover
  get statusIcon() {
    return STATUS_ICONS[this.status] ?? "question";
  }

  get statusTextClass() {
    if (this.status === "done") {
      return "uk-text-success";
    }
    // registration_required waits for the user
    return this.isActive || this.status === "registration_required"
      ? "uk-text-warning"
      : "uk-text-danger";
  }
}

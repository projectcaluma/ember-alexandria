import { service } from "@ember/service";
import { attr, hasMany } from "@ember-data/model";
import { LocalizedModel, localizedAttr } from "ember-localized-model";

export default class MarkModel extends LocalizedModel {
  @service("alexandria-config") config;

  @localizedAttr name;
  @localizedAttr description;
  @attr metainfo;

  @attr createdAt;
  @attr createdByUser;
  @attr createdByGroup;
  @attr modifiedAt;
  @attr modifiedByUser;
  @attr modifiedByGroup;

  @hasMany("document", { inverse: "marks", async: true }) documents;

  get icon() {
    return this.config.markIcons[this.id];
  }

  /**
   * Whether documents in `category` may have this mark. Limited with
   * `metainfo.categories` (slugs, all descendants included), checked by the
   * backend.
   */
  allowsCategory(category) {
    let allowed = this.metainfo?.categories;
    if (!allowed?.length) {
      return true;
    }
    if (!Array.isArray(allowed)) {
      // `includes` on a string would match substrings of slugs
      allowed = [allowed];
    }

    let current = category;
    while (current) {
      if (allowed.includes(current.id)) {
        return true;
      }
      current = current.belongsTo("parent").value();
    }
    return false;
  }
}

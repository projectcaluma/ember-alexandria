import { setupTest } from "dummy/tests/helpers";
import { module, test } from "qunit";

module("Unit | Model | mark", function (hooks) {
  setupTest(hooks);

  test("it limits marks to categories", function (assert) {
    const store = this.owner.lookup("service:store");
    const parent = store.createRecord("category", { id: "decision-documents" });
    const child = store.createRecord("category", { id: "child", parent });
    const other = store.createRecord("category", { id: "decision" });

    const unlimited = store.createRecord("mark", { metainfo: {} });
    const limited = store.createRecord("mark", {
      metainfo: { categories: ["decision-documents"] },
    });
    // A single slug, must not match parts of other slugs
    const single = store.createRecord("mark", {
      metainfo: { categories: "decision-documents" },
    });

    assert.true(unlimited.allowsCategory(other));
    for (const mark of [limited, single]) {
      assert.true(mark.allowsCategory(child));
      assert.false(mark.allowsCategory(other));
    }
  });
});

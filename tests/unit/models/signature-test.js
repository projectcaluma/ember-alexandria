import { setupTest } from "dummy/tests/helpers";
import { module, test } from "qunit";

module("Unit | Model | signature", function (hooks) {
  setupTest(hooks);

  // Replace this with your real tests.
  test("it exists", function (assert) {
    const store = this.owner.lookup("service:store");
    const model = store.createRecord("signature", {});
    assert.ok(model);
  });

  test("it belongs to the version it created", function (assert) {
    const store = this.owner.lookup("service:store");
    const file = store.createRecord("file", { id: "1" });
    const signature = store.createRecord("signature", { signedFile: file });

    assert.strictEqual(signature.signedFileId, "1");
  });
});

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

  test("it is shown in the history like a finished request", function (assert) {
    const store = this.owner.lookup("service:store");
    const file = store.createRecord("file", { id: "1" });
    const signature = store.createRecord("signature", { file });

    assert.strictEqual(signature.status, "done");
    assert.strictEqual(signature.statusLabelClass, "uk-label-success");
    assert.strictEqual(signature.historyFileId, "1");
  });
});

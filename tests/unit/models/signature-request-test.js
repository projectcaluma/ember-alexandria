import { setupTest } from "dummy/tests/helpers";
import { module, test } from "qunit";

module("Unit | Model | signature request", function (hooks) {
  setupTest(hooks);

  // Replace this with your real tests.
  test("it exists", function (assert) {
    const store = this.owner.lookup("service:store");
    const model = store.createRecord("signature-request", {});
    assert.ok(model);
  });

  [
    ["requested", "clock", "uk-text-warning"],
    ["registration_required", "user", "uk-text-warning"],
    ["rejected", "ban", "uk-text-danger"],
    ["done", "check", "uk-text-success"],
    ["unknown", "question", "uk-text-danger"],
  ].forEach(([status, icon, textClass]) => {
    test(`status icon of ${status}`, function (assert) {
      const store = this.owner.lookup("service:store");
      const model = store.createRecord("signature-request", { status });

      assert.strictEqual(model.statusIcon, icon);
      assert.strictEqual(model.statusTextClass, textClass);
    });
  });
});

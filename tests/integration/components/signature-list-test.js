import { render } from "@ember/test-helpers";
import { setupRenderingTest } from "dummy/tests/helpers";
import { hbs } from "ember-cli-htmlbars";
import { module, test } from "qunit";

module("Integration | Component | signature-list", function (hooks) {
  setupRenderingTest(hooks);

  test("it shows signatures, only invalid ones are marked", async function (assert) {
    this.signatures = [
      { id: "valid", kind: "signature", isCurrent: true },
      { id: "invalid", kind: "stamp", isCurrent: false },
    ];

    await render(
      hbs`<SignatureList @signatures={{this.signatures}} @showValidity={{true}} />`,
      { owner: this.engine },
    );

    assert
      .dom("[data-test-signature='valid'] svg[data-icon='file-signature']")
      .exists();
    assert
      .dom("[data-test-signature='invalid'] svg[data-icon='stamp']")
      .exists();
    // The version already shows the date
    assert.dom("[data-test-signature-date]").doesNotExist();
    assert
      .dom("[data-test-signature='valid'] [data-test-signature-invalid]")
      .doesNotExist();
    assert
      .dom("[data-test-signature='invalid'] [data-test-signature-invalid]")
      .exists();
  });

  test("it shows the date outside the version history", async function (assert) {
    this.signatures = [{ id: "1", kind: "signature", isCurrent: true }];

    await render(hbs`<SignatureList @signatures={{this.signatures}} />`, {
      owner: this.engine,
    });

    assert.dom("[data-test-signature-date]").exists();
  });
});

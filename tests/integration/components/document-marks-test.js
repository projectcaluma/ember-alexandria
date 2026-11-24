import { render } from "@ember/test-helpers";
import { setupRenderingTest } from "dummy/tests/helpers";
import { hbs } from "ember-cli-htmlbars";
import { module, test } from "qunit";

module("Integration | Component | document-marks", function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    const config = this.engine.lookup("service:alexandria-config");
    config.enableSignatures = true;
    config.stampMark = "stamp";
  });

  test("it shows marks and signatures", async function (assert) {
    this.document = {
      marks: [
        { id: "stamp", name: "Stamp" },
        { id: "other", name: "Other" },
      ],
      isMarkedForStamp: true,
      isStamped: true,
      isSigned: true,
    };

    await render(hbs`<DocumentMarks @document={{this.document}} />`, {
      owner: this.engine,
    });

    // The stamp mark turns green, no extra stamp icon
    assert.dom("[data-test-document-stamped]").exists({ count: 1 });
    assert
      .dom("[data-test-document-mark='stamp']")
      .hasAttribute("data-test-document-stamped");
    assert.dom("[data-test-document-mark='other']").exists();
    assert.dom("[data-test-document-signed]").exists();
  });

  test("it shows stamps without the mark", async function (assert) {
    this.document = { marks: [], isStamped: true, isSigned: false };

    await render(hbs`<DocumentMarks @document={{this.document}} />`, {
      owner: this.engine,
    });

    assert.dom("[data-test-document-stamped]").exists({ count: 1 });
    assert.dom("[data-test-document-signed]").doesNotExist();
  });

  test("it renders nothing without marks", async function (assert) {
    this.document = { marks: [], isStamped: false, isSigned: false };

    await render(hbs`<DocumentMarks @document={{this.document}} class="x" />`, {
      owner: this.engine,
    });

    assert.dom(".x").doesNotExist();
  });
});

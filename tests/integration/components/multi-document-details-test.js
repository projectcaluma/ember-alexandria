import { click, render } from "@ember/test-helpers";
import { setupRenderingTest } from "dummy/tests/helpers";
import { takesWholeRow } from "dummy/tests/helpers/takes-whole-row";
import { hbs } from "ember-cli-htmlbars";
import { module, test } from "qunit";
import { fake, stub } from "sinon";

module("Integration | Component | multi-document-details", function (hooks) {
  setupRenderingTest(hooks);

  hooks.beforeEach(function () {
    this.config = this.engine.lookup("service:alexandria-config");
    this.config.enableSignatures = true;

    this.setDocuments = (...documents) => {
      this.documents = documents.map((document, index) => ({
        id: String(index),
        title: `Document ${index}`,
        tags: [],
        marks: [],
        ...document,
      }));
    };

    this.renderDetails = () =>
      render(
        hbs`<MultiDocumentDetails
  @selectedDocuments={{this.documents}}
  @refreshDocumentList={{this.refreshDocumentList}}
/>`,
        { owner: this.engine },
      );
  });

  const stampable = { canStamp: true, isStamped: false };
  const stamped = { canStamp: true, isStamped: true };
  const notStampable = { canStamp: false, isStamped: false }; // e.g. no PDF

  test.each(
    "it shows the stamp button",
    [
      [[stampable, stampable], "enabled"],
      [[stampable, stamped], "enabled"],
      [[stampable, notStampable], "disabled"],
      [[notStampable, notStampable], "hidden"],
      [[stamped, stamped], "hidden"],
      [[stampable, stampable], "hidden", { enableStampButton: false }],
      [[stampable, stampable], "hidden", { enableSignatures: false }],
    ],
    async function (assert, [documents, expected, config = {}]) {
      Object.assign(this.config, config);
      this.setDocuments(...documents);

      await this.renderDetails();

      if (expected === "hidden") {
        assert.dom("[data-test-stamp]").doesNotExist();
        assert.notOk(takesWholeRow("[data-test-delete-container]"));
        return;
      }
      assert
        .dom("[data-test-stamp]")
        [expected === "enabled" ? "isEnabled" : "isDisabled"]();
      assert
        .dom("[data-test-stamp]")
        [
          expected === "enabled" ? "doesNotHaveAttribute" : "hasAttribute"
        ]("title");
      assert.ok(takesWholeRow("[data-test-delete-container]"));
    },
  );

  test("it stamps after the confirmation and skips stamped documents", async function (assert) {
    const stamp = stub(
      this.engine.lookup("service:alexandria-documents"),
      "stamp",
    ).resolves();
    this.refreshDocumentList = fake();
    this.setDocuments(stampable, stamped, stampable);

    await this.renderDetails();
    await click("[data-test-stamp]");

    assert
      .dom("[data-test-stamp-message]")
      .hasText(
        "Stamp 2 documents? 1 document is already stamped and will be skipped.",
      );
    assert.ok(stamp.notCalled, "nothing is stamped before the confirmation");

    await click("[data-test-stamp-confirm]");

    assert.deepEqual(stamp.args, [[[this.documents[0], this.documents[2]]]]);
    assert.ok(this.refreshDocumentList.calledOnce, "the list was refreshed");
  });
});

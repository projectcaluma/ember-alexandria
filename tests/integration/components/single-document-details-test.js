import { render, click, fillIn, waitFor } from "@ember/test-helpers";
import { tracked } from "@glimmer/tracking";
import { setupRenderingTest } from "dummy/tests/helpers";
import { hbs } from "ember-cli-htmlbars";
import { setupMirage } from "ember-cli-mirage/test-support";
import { setFlatpickrDate } from "ember-flatpickr/test-support/helpers";
import { module, test } from "qunit";
import { fake, stub } from "sinon";

module("Integration | Component | single-document-details", function (hooks) {
  setupRenderingTest(hooks);
  setupMirage(hooks);

  test("it renders document information", async function (assert) {
    const file = {
      variant: "original",
      name: "some-file.pdf",
      createdByUser: null,
      downloadUrl: "http://test.com",
      download: { perform: fake() },
      fileTypeInfo: {
        label: "PDF",
        icon: "file-pdf",
      },
    };

    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      createdAt: new Date(1998, 11, 11),
      createdByUser: "user1",
      createdByGroup: "group1",
      latestFile: { value: file },
      files: [file],
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-single-doc-details]").doesNotHaveClass("closed");
    assert.dom("[data-test-title-icon]").hasStyle({ color: "rgb(255, 0, 0)" });

    assert.dom("[data-test-title]").hasText(this.selectedDocument.title);
    assert.dom("[data-test-file-type]").hasText("PDF");
    assert.dom("[data-test-file-type] svg[data-icon='file-pdf']").exists();
    assert.dom("[data-test-created-at]").hasText("12/11/1998, 12:00 AM");
    assert
      .dom("[data-test-created-by-user]")
      .hasText(this.selectedDocument.createdByUser.toUpperCase());
    assert
      .dom("[data-test-created-by-group]")
      .hasText(this.selectedDocument.createdByGroup);

    assert.dom("[data-test-delete]").exists();
    assert.dom("[data-test-file-download-link]").exists();
  });

  test("it resumes polling a running signature request", async function (assert) {
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const request = {
      id: "1",
      isActive: true,
      status: "requested",
      reload: fake(() => {
        // Confirmed in the meantime
        request.isActive = false;
        request.status = "done";
      }),
    };
    stub(this.engine.lookup("service:store"), "query").callsFake((model) =>
      Promise.resolve(model === "signature-request" ? [request] : []),
    );
    const success = stub(this.engine.lookup("service:notification"), "success");
    const file = {
      variant: "original",
      name: "some-file.pdf",
      download: { perform: fake() },
      fileTypeInfo: { label: "PDF", icon: "file-pdf" },
    };
    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      latestFile: { value: file },
      files: [file],
      reload: fake.resolves(),
      hasMany: () => ({ reload: fake.resolves() }),
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.ok(request.reload.calledOnce, "the request was polled");
    assert.ok(success.calledOnce, "the signature is reported");
    assert.ok(this.selectedDocument.reload.called, "the document was reloaded");
  });

  test("it shows versions and own requests as history", async function (assert) {
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const original = {
      id: "original",
      variant: "original",
      name: "decision.pdf",
      checksum: "sha256:original",
      createdAt: new Date(2026, 11, 1, 16, 0),
      download: { perform: fake() },
      fileTypeInfo: { label: "PDF", icon: "file-pdf" },
    };
    const signed = {
      ...original,
      id: "signed",
      checksum: "sha256:signed",
      createdAt: new Date(2026, 11, 1, 16, 10),
    };
    const signature = {
      id: "signature",
      kind: "signature",
      isCurrent: true,
      historyFileId: "signed",
    };
    const request = {
      id: "request",
      kind: "signature",
      status: "done",
      isActive: false,
      statusLabelClass: "uk-label-success",
      fileId: "original",
      createdAt: new Date(2026, 11, 1, 16, 5),
      modifiedAt: new Date(2026, 11, 1, 16, 9),
    };
    stub(this.engine.lookup("service:store"), "query").callsFake((model) =>
      Promise.resolve(model === "signature" ? [signature] : [request]),
    );
    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      latestFile: { value: signed },
      files: [signed, original],
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    // Newest first: signed version, request, original version
    const entries = [...this.element.querySelectorAll(".version-history > li")];
    assert.deepEqual(
      entries.map((entry) =>
        entry.hasAttribute("data-test-history-request") ? "request" : "version",
      ),
      ["version", "request", "version"],
    );
    assert
      .dom(entries[0].querySelector("[data-test-signature='signature']"))
      .exists("the signature is shown at the version it created");
    assert
      .dom("[data-test-history-request-status]")
      .hasText("Done", "the request is its own event with its result");
    assert
      .dom("[data-test-history-request-finished-at]")
      .hasText("12/01/2026, 04:09 PM", "finished requests show when");
    assert.dom("[data-test-history-own-requests]").exists();
    // The version the request was started on
    assert
      .dom(entries[1].querySelector("[data-test-file-info-checksum]"))
      .hasText("sha256:original");
  });

  test("it reloads the history after a failed signature", async function (assert) {
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const store = this.engine.lookup("service:store");
    stub(store, "query").resolves([]);
    stub(store, "peekAll").returns([]);
    stub(store, "createRecord").returns({
      // e.g. the PDF can't be signed, the request ended as `failed`
      save: fake.rejects(new Error("400")),
      rollbackAttributes: fake(),
    });
    stub(this.engine.lookup("service:notification"), "danger");
    const file = {
      id: "1",
      variant: "original",
      name: "some-file.pdf",
      download: { perform: fake() },
      fileTypeInfo: { label: "PDF", icon: "file-pdf" },
    };
    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      latestFile: { value: file },
      files: [file],
      canSign: true,
      reload: fake.resolves(),
      hasMany: () => ({ reload: fake.resolves() }),
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );
    await click("[data-test-sign]");

    assert.ok(this.selectedDocument.reload.called, "the history was reloaded");
  });

  test("delete document", async function (assert) {
    const router = this.engine.lookup("service:router");

    stub(router, "currentRouteName").get(() => null);
    router.transitionTo = fake();

    const destroy = fake();
    this.selectedDocument = {
      id: 1,
      title: "Test",
      destroyRecord: async () => destroy(),
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}}/>`,
      { owner: this.engine },
    );

    await click("[data-test-delete]");
    await click("[data-test-delete-confirm]");

    assert.ok(destroy.calledOnce, "destroyRecord was called once");
    assert.ok(router.transitionTo.calledOnce, "transitionTo was called once");
  });

  test("edit document title", async function (assert) {
    // To prevent:
    // Error: Assertion Failed: You attempted to update [object Object].title to "edited", but it is being tracked by a tracking context, such as a template, computed property, or observer. In order to make sure the context updates properly, you must invalidate the property when updating it. You can mark the property as `@tracked`, or use `@ember/object#set` to do this.
    class Document {
      @tracked title = "unedited";
      save = fake();
    }
    this.selectedDocument = new Document();
    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}}/>`,
      { owner: this.engine },
    );

    assert.dom("[data-test-title]").exists();
    assert.dom("[data-test-title-input]").doesNotExist();

    await click("[data-test-edit-title]");

    assert.dom("[data-test-title]").doesNotExist();
    assert.dom("[data-test-title-input]").exists();

    assert.dom("[data-test-title-input]").hasValue("unedited");

    await fillIn("[data-test-title-input]", "");
    assert.dom("[data-test-title-input]").hasValue("");
    assert.dom("[data-test-save]").isDisabled();

    await fillIn("[data-test-title-input]", "edited");
    assert.dom("[data-test-title-input]").hasValue("edited");

    await click("[data-test-save]");

    assert.dom("[data-test-title]").exists();
    assert.dom("[data-test-title-input]").doesNotExist();

    assert.ok(this.selectedDocument.save.calledOnce, "save was called once");
  });

  test("edit document date", async function (assert) {
    class Document {
      @tracked date = "2023-01-01";
      save = fake();
    }
    this.selectedDocument = new Document();

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}}/>`,
      { owner: this.engine },
    );

    assert.dom("[data-test-date]").exists();
    assert.dom("[data-test-date-input]").doesNotExist();

    assert.dom("[data-test-date]").hasText("01/01/2023");

    await click("[data-test-edit-date]");

    assert.dom("[data-test-date]").doesNotExist();
    assert.dom("[data-test-date-input]").exists();

    await setFlatpickrDate("[data-test-date-input]", new Date("2023-10-31"));
    await waitFor("[data-test-date]");

    assert.dom("[data-test-date]").exists();
    assert.dom("[data-test-date-input]").doesNotExist();

    assert.dom("[data-test-date]").hasText("10/31/2023");
  });

  test("it renders conversion", async function (assert) {
    this.selectedDocument = {
      latestFile: { value: { mimeType: "application/pdf" } },
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-convert-button]").doesNotExist();

    this.selectedDocument = {
      latestFile: {
        value: { mimeType: "application/vnd.oasis.opendocument.text" },
      },
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-convert-button]").exists();
  });

  test("it renders WebDAV button", async function (assert) {
    this.selectedDocument = {
      latestFile: { value: { mimeType: "application/pdf" } },
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-web-dav-button]").doesNotExist();

    this.selectedDocument = {
      latestFile: {
        value: {
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
      },
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-web-dav-button]").exists();
  });
});

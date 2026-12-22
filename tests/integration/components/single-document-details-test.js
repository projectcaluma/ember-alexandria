import { render, click, fillIn, waitFor } from "@ember/test-helpers";
import { tracked } from "@glimmer/tracking";
import { setupRenderingTest } from "dummy/tests/helpers";
import { takesWholeRow } from "dummy/tests/helpers/takes-whole-row";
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
    // Without the sign button, delete takes a whole row
    assert.ok(takesWholeRow("[data-test-delete-container]"));
    assert.dom("[data-test-file-download-link]").exists();
  });

  [
    ["deepsign", "Sign (QES)", true],
    ["local", "Sign (AES)", true],
    ["other", "Sign", false],
  ].forEach(([backend, label, help]) => {
    test(`sign button with backend ${backend}`, async function (assert) {
      const config = this.engine.lookup("service:alexandria-config");
      config.enableSignatures = true;
      config.signatureBackend = backend;
      // Signature history
      stub(this.engine.lookup("service:store"), "query").resolves([]);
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
        canSign: true,
      };

      await render(
        hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
        { owner: this.engine },
      );

      assert.dom("[data-test-sign]").hasText(label);
      // Delete fits next to the sign button
      assert
        .dom("[data-test-delete-container]")
        .doesNotHaveClass("uk-width-1-1");
      if (help) {
        assert.dom("[data-test-sign-help]").exists();
      } else {
        assert.dom("[data-test-sign-help]").doesNotExist();
      }
    });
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
      signedFileId: "signed",
    };
    const done = {
      id: "done",
      kind: "signature",
      status: "done",
      isActive: false,
      statusTextClass: "uk-text-success",
      statusIcon: "check",
      sourceFileId: "original",
      createdAt: new Date(2026, 11, 1, 16, 5),
      modifiedAt: new Date(2026, 11, 1, 16, 9),
    };
    const rejected = {
      id: "rejected",
      kind: "stamp",
      status: "rejected",
      isActive: false,
      statusTextClass: "uk-text-danger",
      statusIcon: "ban",
      sourceFileId: "signed",
      createdAt: new Date(2026, 11, 1, 16, 20),
      modifiedAt: new Date(2026, 11, 1, 16, 21),
    };
    stub(this.engine.lookup("service:store"), "query").callsFake((model) =>
      Promise.resolve(model === "signature" ? [signature] : [done, rejected]),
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

    // Newest first: rejected request, signed version, original version. The
    // done request is shown by the signed version.
    const entries = [...this.element.querySelectorAll(".version-history > li")];
    assert.deepEqual(
      entries.map((entry) => entry.getAttribute("data-test-history-request")),
      ["rejected", null, null],
    );
    assert
      .dom("[data-test-history-request-status]")
      .hasText("Rejected", "the request is its own event with its result");
    assert
      .dom("[data-test-history-request-finished-at]")
      .hasText("12/01/2026, 04:21 PM", "finished requests show when");
    // Started on the version below it, no need to repeat it
    assert
      .dom(entries[0].querySelector("[data-test-file-info]"))
      .doesNotExist();
    assert
      .dom(entries[1].querySelector("[data-test-signature='signature']"))
      .exists("the signature is shown at the version it created");
    assert
      .dom(entries[1].querySelector("[data-test-version-label]"))
      .hasText("Signed", "the version says why it exists");
    assert
      .dom(entries[2].querySelector("[data-test-version-label]"))
      .hasText("New version");
    assert.dom("[data-test-history-own-requests]").exists();
  });

  test("it shows when the signatures are no longer current", async function (assert) {
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const version = (id, minute) => ({
      id,
      variant: "original",
      name: "decision.pdf",
      createdAt: new Date(2026, 11, 1, 16, minute),
      download: { perform: fake() },
      fileTypeInfo: { label: "PDF", icon: "file-pdf" },
    });
    const signed = version("signed", 10);
    const replaced = version("replaced", 30);
    const signature = {
      id: "signature",
      kind: "signature",
      isCurrent: false,
      signedFileId: "signed",
    };
    stub(this.engine.lookup("service:store"), "query").callsFake((model) =>
      Promise.resolve(model === "signature" ? [signature] : []),
    );
    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      latestFile: { value: replaced },
      files: [replaced, signed, version("original", 0)],
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.dom("[data-test-current-signatures]").exists();
    assert.dom("[data-test-no-current-signatures]").exists();
    assert
      .dom("[data-test-invalidating-version]")
      .includesText("12/01/2026, 04:30 PM", "the version after the signed one");
  });

  test("it hides signatures if they are not enabled", async function (assert) {
    // Enabled in the dummy app
    this.engine.lookup("service:alexandria-config").enableSignatures = false;
    const query = stub(this.engine.lookup("service:store"), "query");
    const file = {
      id: "1",
      variant: "original",
      name: "decision.pdf",
      download: { perform: fake() },
      fileTypeInfo: { label: "PDF", icon: "file-pdf" },
    };
    this.selectedDocument = {
      title: "Test",
      category: { color: "#F00" },
      latestFile: { value: file },
      files: [file],
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );

    assert.notOk(
      query.args.some(([model]) => model.startsWith("signature")),
      "no signatures are fetched",
    );
    assert.dom("[data-test-current-signatures]").doesNotExist();
    assert.dom("[data-test-history-own-requests]").doesNotExist();
    assert.dom("[data-test-sign]").doesNotExist();
    assert.dom("[data-test-version-label]").hasText("New version");
  });

  test.each(
    "it shows the sign and stamp button individually",
    [
      // [config, document, sign, stamp]
      [{}, {}, true, true],
      [{ enableSignButton: false }, {}, false, true],
      [{ enableStampButton: false }, {}, true, false],
      [{ enableSignatures: false }, {}, false, false],
      [{}, { canSign: false }, false, true],
      [{}, { canStamp: false }, true, false],
      [{}, { isStamped: true }, true, false],
    ],
    async function (assert, [config, document, sign, stamp]) {
      Object.assign(this.engine.lookup("service:alexandria-config"), {
        enableSignatures: true,
        ...config,
      });
      stub(this.engine.lookup("service:store"), "query").resolves([]);
      this.selectedDocument = {
        title: "Test",
        files: [],
        canSign: true,
        canStamp: true,
        ...document,
      };

      await render(
        hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
        { owner: this.engine },
      );

      assert.dom("[data-test-sign]").exists({ count: sign ? 1 : 0 });
      assert.dom("[data-test-stamp]").exists({ count: stamp ? 1 : 0 });
    },
  );

  test("it stamps the document after the confirmation", async function (assert) {
    const query = stub(this.engine.lookup("service:store"), "query");
    query.resolves([]);
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const stamp = stub(
      this.engine.lookup("service:alexandria-documents"),
      "stamp",
    ).callsFake(async () => {
      // Reloaded by the service, hides the button
      this.selectedDocument.isStamped = true;
    });
    this.refreshDocumentList = fake();
    this.selectedDocument = new (class {
      title = "Decision";
      files = [];
      canStamp = true;
      @tracked isStamped = false;
    })();

    await render(
      hbs`<SingleDocumentDetails
  @document={{this.selectedDocument}}
  @refreshDocumentList={{this.refreshDocumentList}}
/>`,
      { owner: this.engine },
    );
    query.resetHistory();
    await click("[data-test-stamp]");

    assert
      .dom("[data-test-stamp-message]")
      .hasText('Stamp document "Decision"?');
    assert.ok(stamp.notCalled, "nothing is stamped before the confirmation");

    await click("[data-test-stamp-confirm]");

    assert.deepEqual(stamp.args, [[[this.selectedDocument]]]);
    assert.ok(query.called, "the history was reloaded");
    assert.ok(this.refreshDocumentList.calledOnce, "the list was refreshed");
    assert.dom("[data-test-stamp]").doesNotExist();
    assert.dom(".uk-modal.uk-open", document.body).doesNotExist();
  });

  test("it keeps polling after the dialog is closed", async function (assert) {
    this.engine.lookup("service:alexandria-config").enableSignatures = true;
    const store = this.engine.lookup("service:store");
    stub(store, "query").resolves([]);
    stub(store, "peekAll").returns([]);
    const request = {
      isActive: true,
      status: "requested",
      save: fake.resolves(),
      reload: fake(() => {
        // Confirmed on the phone after the dialog was closed
        request.isActive = false;
        request.status = "done";
      }),
    };
    stub(store, "createRecord").returns(request);
    const success = stub(this.engine.lookup("service:notification"), "success");
    const file = {
      id: "1",
      variant: "original",
      name: "decision.pdf",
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
    };

    await render(
      hbs`<SingleDocumentDetails @document={{this.selectedDocument}} />`,
      { owner: this.engine },
    );
    // Delete fits next to the sign button
    assert.notOk(takesWholeRow("[data-test-delete-container]"));
    await click("[data-test-sign]");
    await click("[data-test-sign-close]");

    assert.ok(request.reload.calledOnce, "the request was polled");
    assert.ok(success.calledOnce, "the signature is reported");
    assert.ok(this.selectedDocument.reload.called, "the document was reloaded");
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

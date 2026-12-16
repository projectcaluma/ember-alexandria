import { setupTest } from "dummy/tests/helpers";
import { setupMirage } from "ember-cli-mirage/test-support";
import { module, test } from "qunit";
import { fake } from "sinon";

module("Unit | Service | alexandria-documents", function (hooks) {
  setupTest(hooks);
  setupMirage(hooks);

  test.each(
    "it uploads documents",
    [
      {},
      { muteNotification: true },
      { muteNotification: false },
      { extraMetainfo: { foo: "bar" } },
    ],
    async function (assert, options) {
      const service = this.engine.lookup("service:alexandria-documents");
      const store = this.owner.lookup("service:store");

      const category = await store.findRecord(
        "category",
        this.server.create("category").id,
      );

      const docxMimeType =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      const files = [
        new File(["1"], "test1.docx", { type: docxMimeType }),
        new File(["2"], "test2.docx", { type: docxMimeType }),
        new File(["3"], "test3.docx", { type: docxMimeType }),
      ];

      const fakeSuccess = fake();
      Object.defineProperty(
        this.owner.lookup("service:notification"),
        "success",
        {
          value: fakeSuccess,
        },
      );

      await service.upload(category, files, options);

      if (options.muteNotification) {
        assert.strictEqual(fakeSuccess.callCount, 0);
      } else {
        assert.strictEqual(fakeSuccess.callCount, 1);
        assert.deepEqual(
          fakeSuccess.args[0][0],
          `${files.length} documents were uploaded successfully.`,
        );
      }

      const requests = this.server.pretender.handledRequests.filter(
        (request) => !request.url.includes("categories"),
      );

      assert.strictEqual(requests.length, files.length);

      // Files will be uploaded in parallel. So, we cannot know the order.
      const documentRequests = requests.filter((request) =>
        request.url.endsWith("documents"),
      );

      assert.strictEqual(documentRequests.length, files.length);
      await Promise.all(
        documentRequests.map(
          (request) =>
            new Promise((resolve) => {
              const blob = request.requestBody.get("data");
              const reader = new FileReader();
              reader.readAsText(blob);
              reader.onload = () => {
                const result = JSON.parse(reader.result);

                assert.deepEqual(result.category, category.id);
                assert.deepEqual(result.metainfo, options.extraMetainfo || {});
                assert.ok(result.title.match(/^test\d\.docx$/));

                resolve();
              };
            }),
        ),
      );
    },
  );

  test("it restricts mime type", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const store = this.owner.lookup("service:store");

    const category = await store.findRecord(
      "category",
      this.server.create("category", {
        name: { en: "Foo" },
        allowedMimeTypes: { "application/pdf": null },
      }).id,
    );
    const files = [new File(["1"], "test1.docx")];

    const fakeDanger = fake();
    Object.defineProperty(this.owner.lookup("service:notification"), "danger", {
      value: fakeDanger,
    });

    await service.upload(category, files);

    assert.strictEqual(fakeDanger.callCount, 1);
    assert.deepEqual(
      fakeDanger.args[0][0],
      'In category "Foo" only pdf can be uploaded.',
    );
  });

  test("it restricts file extensions", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const store = this.owner.lookup("service:store");

    const category = await store.findRecord(
      "category",
      this.server.create("category", {
        allowedMimeTypes: { "image/jpeg": ["jpeg"] },
      }).id,
    );

    const file = (name) => new File(["1"], name, { type: "image/jpeg" });

    assert.true(service.validateMimeType(file("test.jpeg"), category));
    // extensions are matched case insensitively
    assert.true(service.validateMimeType(file("TEST.JPEG"), category));
    // the mime type is allowed but the extension is not
    assert.false(service.validateMimeType(file("test.jpg"), category));
  });

  test("it validates configured custom mime types", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const config = this.engine.lookup("service:alexandria-config");
    const store = this.owner.lookup("service:store");

    config.customMimeTypes = { "application/vnd.sqlite3": ["gpkg"] };

    const category = await store.findRecord(
      "category",
      this.server.create("category", {
        allowedMimeTypes: { "application/vnd.sqlite3": null },
      }).id,
    );

    // the mime type of the file is unknown, therefore it is guessed from the
    // file name with the configured custom mime types
    assert.true(
      service.validateMimeType(new File(["1"], "map.gpkg"), category),
    );
    assert.false(
      service.validateMimeType(new File(["1"], "map.txt"), category),
    );
  });

  test("it replaces documents", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const store = this.owner.lookup("service:store");

    const document = await store.findRecord(
      "document",
      this.server.create("document").id,
    );
    const file = new File([""], "test.docx");

    await service.replace(document, file);

    const requests = this.server.pretender.handledRequests.filter(
      (request) => !request.url.includes("documents"),
    );

    assert.strictEqual(requests.length, 1);
    assert.ok(requests[0].url.endsWith("files"));
  });

  test("it adds copied documents to the store", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const store = this.owner.lookup("service:store");

    const sourceCategory = this.server.create("category");
    const targetCategory = this.server.create("category");

    const originalDocument = this.server.create("document", {
      category: sourceCategory,
    });

    await store.findRecord("document", originalDocument.id);

    const targetCategoryModel = await store.findRecord(
      "category",
      targetCategory.id,
    );

    const result = await service.copy(
      [originalDocument.id],
      targetCategoryModel,
    );

    assert.deepEqual(result, [true]);

    const copiedDocument = this.server.schema.documents
      .all()
      .models.find((document) => document.id !== originalDocument.id);

    const copiedDocumentModel = store.peekRecord("document", copiedDocument.id);

    assert.ok(copiedDocumentModel, "the copied document is added to the store");
    assert.strictEqual(
      copiedDocumentModel.category.id,
      targetCategory.id,
      "the copied document has the target category",
    );
  });

  test("it downloads documents", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const store = this.owner.lookup("service:store");

    const document = this.server.create("document");
    const file = this.server.create("file", {
      document,
      name: document.title,
      variant: "original",
      downloadUrl: "http://earth.planet?expires=123456",
    });
    const documentModel = await store.findRecord("document", document.id);
    const fileModel = await store.findRecord("file", file.id);
    documentModel.latestFile = { value: fileModel };
    await service.download.perform([documentModel]);

    const requests = this.server.pretender.handledRequests;

    assert.strictEqual(requests.length, 4);
    assert.ok(requests[0].url.includes("documents"));
    assert.ok(requests[1].url.includes("files"));
    assert.ok(requests[2].url.includes("documents"));
    assert.ok(requests[3].url.includes("files"));
  });

  test("it stamps documents", async function (assert) {
    const service = this.engine.lookup("service:alexandria-documents");
    const notification = this.engine.lookup("service:notification");
    const success = fake();
    const danger = fake();
    Object.defineProperty(notification, "success", { value: success });
    Object.defineProperty(notification, "danger", { value: danger });

    let running = 0;
    let maxRunning = 0;
    const unloadRecord = fake();
    const createRecord = fake((_, { sourceFile }) => ({
      unloadRecord,
      async save() {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        if (sourceFile.id === "2") {
          throw new Error("failed");
        }
      },
    }));
    service.store = { createRecord };

    const documents = ["1", "2", "3", "4", "5"].map((id) => ({
      id,
      title: `<b>${id}</b>`,
      latestFile: { value: { id } },
      reload: fake.resolves(),
    }));

    await service.stamp(documents);

    assert.strictEqual(maxRunning, 3, "at most 3 at the same time");
    assert.deepEqual(createRecord.args[0], [
      "signature-request",
      { sourceFile: { id: "1" }, kind: "stamp" },
    ]);
    assert.ok(unloadRecord.calledOnce, "the failed request was removed");
    assert.ok(
      documents.every(({ reload }) => reload.calledOnce),
      "all documents were reloaded",
    );
    assert.strictEqual(success.args[0][0], "4 documents stamped successfully.");
    assert.strictEqual(
      danger.args[0][0].toString(),
      "1 document could not be stamped: &lt;b&gt;2&lt;/b&gt;",
      "titles are escaped",
    );
  });
});

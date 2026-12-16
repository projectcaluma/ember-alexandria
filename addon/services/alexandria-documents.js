import { action } from "@ember/object";
import Service, { service } from "@ember/service";
import { tracked } from "@glimmer/tracking";
import { task } from "ember-concurrency";
import { saveAs } from "file-saver";

import { ErrorHandler } from "ember-alexandria/utils/error-handler";

/**
 * Get the lowercased extension of the given file name, without the leading
 * dot. File names without an extension result in an empty string.
 *
 * @param {String} filename The name of the file
 * @returns {String} The file extension
 */
const getExtension = (filename) => {
  const index = filename.lastIndexOf(".");

  return index > 0 ? filename.slice(index + 1).toLowerCase() : "";
};

export default class AlexandriaDocumentsService extends Service {
  @service store;
  @service("alexandria-config") config;
  @service router;
  @service notification;
  @service intl;
  @service fetch;

  @tracked selectedDocuments = [];
  @tracked shortcutsDisabled = false;
  // Incrementing this counter invalidates DocumentView's tracked query.
  // Each successful move-copy fallback must trigger a fresh document fetch.
  @tracked documentListRevision = 0;

  @action
  refreshDocumentList() {
    this.documentListRevision++;
  }

  constructor(...args) {
    super(...args);
    // Initialise the selected documents based on the query params of the route
    const documentQueryParam =
      this.router.externalRouter?.currentRoute?.queryParams?.document;
    if (documentQueryParam) {
      documentQueryParam.split(",").map(async (id) => {
        // Files included, the details would fetch each one on its own
        this.selectDocument(
          await this.store.findRecord("document", id, { include: "files" }),
        );
      });
    }
  }

  /**
   * Updates the route depending to reflect the currently selected documents
   */
  updateRoute() {
    const docs =
      this.selectedDocuments.length === 0
        ? undefined
        : this.selectedDocuments.map((d) => d.id);

    this.router.transitionTo(this.router.currentRouteName, {
      queryParams: {
        document: docs,
      },
    });
  }

  /**
   * Throw a error if mime type of document does't match category allowedMimeTypes
   */
  mimeTypeErrorNotification(category) {
    this.notification.danger(
      this.intl.t("alexandria.errors.invalid-file-type", {
        category: category.name,
        types: category.allowedExtensions,
      }),
    );
  }

  uploadFile = task(
    { enqueue: true, maxConcurrency: 3 },
    async (file, category, extraMetainfo) => {
      const metainfo = {
        ...this.config.defaultModelMeta.document,
        ...(extraMetainfo || {}),
      };

      const documentModel = this.store.createRecord("document", {
        category,
        metainfo,
        createdByGroup: this.config.activeGroup,
        modifiedByGroup: this.config.activeGroup,
        content: file,
      });
      // must be set outside for localized model
      documentModel.title = file.name;

      try {
        await documentModel.save();
      } catch (e) {
        // Remove the new model from the store if the upload failed
        documentModel.unloadRecord();
        throw e;
      }

      return documentModel;
    },
  );

  /**
   * Uploads one or multiple files and creates the necessary document and
   * files entries on the API.
   *
   * @param {Object|String|Number} category Either an ID or category instance.
   * @param {Array<File>} files The file(s) from input[type=file].
   * @param {Object} options Upload options.
   */
  async upload(
    category,
    files,
    { muteNotification = false, extraMetainfo = {} } = {},
  ) {
    if (!category.id) {
      category =
        this.store.peekRecord("category", category) ||
        (await this.store.findRecord("category", category));
    }

    for (const file of files) {
      if (!this.validateMimeType(file, category)) {
        this.mimeTypeErrorNotification(category);
        return;
      }
    }

    const uploaded = await Promise.all(
      Array.from(files).map(async (file) => {
        try {
          return await this.uploadFile.perform(file, category, extraMetainfo);
        } catch (error) {
          return error;
        }
      }),
    );

    const successes = uploaded.filter((doc) => !(doc instanceof Error));
    const errors = uploaded.filter((doc) => doc instanceof Error);

    errors.forEach((error) => {
      new ErrorHandler(this, error).notify("alexandria.errors.upload-document");
    });

    if (successes.length > 0 && !muteNotification) {
      this.notification.success(
        this.intl.t("alexandria.success.upload-document", {
          count: successes.length,
        }),
      );
    }

    return successes;
  }

  /**
   * Uploads a new version of a file and creates the necessary API entry.
   *
   * @param {Object} document A document instance.
   * @param {File} file The file from input[type=file].
   */
  async replace(document, file) {
    const fileModel = this.store.createRecord("file", {
      name: file.name,
      variant: "original",
      document,
      createdByGroup: this.config.activeGroup,
      modifiedByGroup: this.config.activeGroup,
      content: file,
    });
    await fileModel.save();
  }

  /**
   * Moves one or multiple files to a new category.
   *
   * @param {Object} newCategory category instance.
   * @param {Array<Number>} documentIds.
   */
  async move(newCategory, documentIds) {
    const INVALID_FILE_TYPE = "invalid-file-type";

    const states = await Promise.all(
      documentIds.map(async (id) => {
        const document = this.store.peekRecord("document", id);
        if (!document || document.category.id === newCategory.id) {
          return true;
        }

        const files = (await document.files) ?? [];
        if (
          files
            .filter((f) => f.variant === "original")
            .some((file) => !this.validateMimeType(file, newCategory))
        ) {
          return {
            error: INVALID_FILE_TYPE,
            document,
          };
        }

        const previousCategory = this.store.peekRecord(
          "category",
          document.category.id,
        );

        try {
          document.category = newCategory;
          await document.save();
          return true;
        } catch (error) {
          document.category = previousCategory;
          if (error.errors?.[0]?.status !== "403") {
            new ErrorHandler(this, error).notify();
            return false;
          }

          return {
            error: 403,
            document,
          };
        }
      }),
    );

    if (states.some((state) => state.error === INVALID_FILE_TYPE)) {
      this.mimeTypeErrorNotification(newCategory);
    }

    return states;
  }

  /**
   * Copies one or multiple files.
   *
   * @param {Array<Number>} documentIds.
   * @param {Object} category category instance.
   */
  async copy(documentIds, category = null) {
    const INVALID_FILE_TYPE = "invalid-file-type";

    const states = await Promise.all(
      documentIds.map(async (id) => {
        const originalDocument = this.store.peekRecord("document", id);
        if (!originalDocument) {
          return true;
        }

        const files = (await originalDocument.files) ?? [];
        if (
          category &&
          files
            .filter((f) => f.variant === "original")
            .some((file) => !this.validateMimeType(file, category))
        ) {
          return INVALID_FILE_TYPE;
        }

        const adapter = this.store.adapterFor("document");
        let url = adapter.buildURL("document", originalDocument.id);
        url += "/copy";

        const data = {
          type: "documents",
          id: originalDocument.id,
          relationships: {},
        };

        if (category) {
          data.relationships.category = {
            data: {
              id: category.id,
              type: "categories",
            },
          };
        }

        try {
          const response = await this.fetch.fetch(url, {
            method: "POST",
            body: JSON.stringify({ data }),
          });

          this.store.pushPayload(await response.json());

          return true;
        } catch (error) {
          new ErrorHandler(this, error).notify();

          return false;
        }
      }),
    );

    if (states.includes(INVALID_FILE_TYPE)) {
      this.mimeTypeErrorNotification(category);
      return states.map((state) =>
        state === INVALID_FILE_TYPE ? false : state,
      );
    }

    return states;
  }

  stampDocument = task(
    { enqueue: true, maxConcurrency: 3 },
    async (document) => {
      const result = { document };
      let request;

      try {
        await document.latestFile.promise;
        request = this.store.createRecord("signature-request", {
          sourceFile: document.latestFile.value,
          kind: "stamp",
        });
        await request.save();
      } catch (error) {
        request?.unloadRecord();
        result.error = error;
      }

      // Also after an error, the document may have changed
      try {
        await document.reload({ include: "files" });
      } catch (error) {
        console.error(error);
      }

      return result;
    },
  );

  /**
   * Stamps the latest file of one or multiple documents.
   *
   * @param {Array<Object>} documents The document instances.
   */
  async stamp(documents) {
    const results = await Promise.all(
      documents.map((document) => this.stampDocument.perform(document)),
    );
    const failed = results.filter(({ error }) => error);
    const count = results.length - failed.length;

    if (count) {
      this.notification.success(
        this.intl.t("alexandria.success.stamp-document", { count }),
      );
    }

    if (failed.length && documents.length === 1) {
      new ErrorHandler(this, failed[0].error).notify(
        "alexandria.errors.stamp-document",
      );
    } else if (failed.length) {
      failed.forEach(({ error }) => console.error(error));
      this.notification.danger(
        this.intl.t("alexandria.errors.stamp-documents", {
          count: failed.length,
          titles: failed.map(({ document }) => document.title).join(", "),
          // escape the titles, notifications render HTML
          htmlSafe: true,
        }),
      );
    }
  }

  /**
   * Clears the document selection
   */
  @action clearDocumentSelection() {
    this.selectedDocuments = [];
    this.updateRoute();
  }

  /**
   * Checks if the document is selected
   *
   * @param {Object} doc an EmberData representation of a Document
   * @returns {Boolean} If the document is selected
   */
  @action documentIsSelected(doc) {
    return !!this.selectedDocuments.find((d) => d.id === doc.id);
  }

  /**
   * Selects the document
   * @param {Object} doc an EmberData representation of a Document
   */
  @action selectDocument(doc) {
    if (!this.selectedDocuments.includes(doc)) {
      this.selectedDocuments = [...this.selectedDocuments, doc];
      this.updateRoute();
    }
  }

  /**
   * Removes a document from the document selection
   * @param {Object} doc an EmberData representation of a Document
   */
  @action deselectDocument(doc) {
    this.selectedDocuments = this.selectedDocuments.filter(
      (d) => d.id !== doc.id,
    );
    this.updateRoute();
  }

  enableShortcuts() {
    this.shortcutsDisabled = false;
  }
  disableShortcuts() {
    this.shortcutsDisabled = true;
  }

  download = task({ drop: true }, async (documents) => {
    try {
      if (documents.length === 1) {
        const doc = documents[0];
        await doc.reload(); // always reload the document to get the latest file (webdav)
        await doc.latestFile.promise;
        const file = doc.latestFile.value;
        return await file.download.perform();
      }

      // If we want to save a zip of files we need to do some more stuff
      // Compile an array of original file PKs
      const originalFilePKs = encodeURIComponent(
        documents.map((doc) => doc.latestFile.value.id).join(","),
      );

      let url = this.config?.zipDownloadHost || ""; // in case we need to send the zipDownload to another URL
      url += this.config?.zipDownloadNamespace || ""; // in case we need to namespace the alexandria api
      url += "/api/v1/files/multi";
      url += `?filter[files]=${originalFilePKs}`; // list of files we want to download

      // Some alexandria applications require the document-meta as well
      if (this.config.modelMetaFilters.document) {
        url += `&filter[document-metainfo]=${encodeURIComponent(
          JSON.stringify(this.config.modelMetaFilters.document),
        )}`;
      }

      const transfer = await this.fetch.fetch(url, { mode: "cors" });
      const bytes = await transfer.blob();
      saveAs(bytes, `Download-${documents.length}-files.zip`);
    } catch (error) {
      new ErrorHandler(this, error).notify("alexandria.errors.save-file");
    }
  });

  /**
   * Check whether the file is allowed in the target category. Its mime type
   * must be allowed by the category and, if the category configures
   * extensions for that mime type, its file extension as well. A category
   * without configured mime types allows everything.
   *
   * @param {File} file Either an uploaded file or an existing file model
   * @param {Category} category The category the file is uploaded or moved to
   * @returns {Boolean} Whether the file is allowed in the category
   */
  validateMimeType(file, category) {
    if (!Object.keys(category.allowedMimeTypes).length) {
      // If there are no mime types configured, we allow everything
      return true;
    }

    const mimeType =
      file instanceof File
        ? file.type || this.config.mime.getType(file.name)
        : file.mimeType;

    if (!Object.hasOwn(category.allowedMimeTypes, mimeType)) {
      return false;
    }

    const allowedExtensions = category.allowedMimeTypes[mimeType];

    if (
      allowedExtensions?.length &&
      !allowedExtensions
        .map((extension) => extension.toLowerCase())
        .includes(getExtension(file.name))
    ) {
      return false;
    }

    return true;
  }
}

import { module, test } from "qunit";

import { displayType } from "ember-alexandria/utils/signature";

module("Unit | Utility | signature", function () {
  test("it displays stamps independent of their type", function (assert) {
    // A stamp may technically be a qualified seal
    assert.strictEqual(
      displayType({ kind: "stamp", signatureType: "qualified" }),
      "stamp",
    );
    assert.strictEqual(
      displayType({ kind: "signature", signatureType: "qualified" }),
      "qualified",
    );
  });
});

// Key in the `alexandria.esign.types` translations of a signature or signature
// request. The type of a stamp depends on the provider, e.g. a timestamp or a
// qualified seal.
export function displayType({ kind, signatureType }) {
  return kind === "stamp" ? "stamp" : signatureType;
}

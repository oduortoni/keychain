/*
 * KeyChain address derivation.
 *
 * Exposes on KeyChain:
 *   crypto_address_from_public(publicKey) -> Uint8Array(32)
 *   crypto_address_to_hex(address) -> string
 *   crypto_address_from_hex(hex) -> Uint8Array(32)
 *
 * v0 derivation: SHA-256 of a domain prefix ("KCA") concatenated with the
 * 32-byte Ed25519 public key. Domain-separated so future derivations cannot
 * collide with plain SHA-256(publicKey) used elsewhere.
 */
(function initAddress(global) {
  "use strict";

  const PREFIX = new Uint8Array([0x4b, 0x43, 0x41]); // "KCA"

  function addressFromPublic(publicKey) {
    if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) {
      throw new Error("CRYPTO_INVALID_KEY");
    }
    const sha = global.KeyChain.crypto_sha256;
    const ctx = global.KeyChain.crypto_sha256_init();
    global.KeyChain.crypto_sha256_update(ctx, PREFIX);
    global.KeyChain.crypto_sha256_update(ctx, publicKey);
    return global.KeyChain.crypto_sha256_final(ctx);
  }

  function toHex(bytes) {
    let s = "0x";
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }

  function fromHex(hex) {
    if (typeof hex !== "string") throw new Error("CRYPTO_INVALID_ARGUMENT");
    if (hex.startsWith("0x")) hex = hex.slice(2);
    if (hex.length !== 64) throw new Error("CRYPTO_INVALID_ARGUMENT");
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
    return out;
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.crypto_address_from_public = addressFromPublic;
  global.KeyChain.crypto_address_to_hex = toHex;
  global.KeyChain.crypto_address_from_hex = fromHex;
})(window);

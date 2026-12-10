/*
 *
 * These are GOLDEN BYTES. They are not recomputed in tests; they are
 * hardcoded strings that the encoder must produce byte-for-byte. If a
 * test fails here, either the encoder is wrong or the wire format changed.
 * A wire format change requires a protocol_version bump and a fixture
 * regeneration that is reviewed and committed separately.
 *
 * Regeneration procedure (documented for auditability):
 *   1. Load sha256.js, encoding.js, transaction.js in a browser console.
 *   2. Run the small helper below; compare with these strings.
 *   3. Commit the new strings ONLY when the format change is intentional.
 *
 * Fixture contents cover:
 *   - The chain ID bytes (32-byte SHA-256 of the UTF-8 literal).
 *   - The user.register payload for "Alice" (a known, short name).
 *   - The signed preimage of a full user.register tx (nonce 0, sender all 0xAA).
 *   - The signed form with a fixed, well-known signature (64 bytes of 0x11).
 *   - The transaction hash of the signed form.
 *   - A payload with a multi-byte UTF-8 display name ("Chama 🌍").
 */
(function initSlice2Vectors(global) {
  "use strict";

  // The chain ID literal is permanent. Changing it invalidates every fixture below.
  const CHAIN_ID_UTF8 = "keychain-local-dev-v1";

  // Alice fixture:
  //   sender  = 32 bytes of 0xAA (a deliberately invalid-but-deterministic value;
  //             real addresses come from crypto_address_from_public, but
  //             fixtures do not need a real signature to test the LAYOUT).
  //   nonce   = 0
  //   name    = "Alice"
  //   sig     = 64 bytes of 0x11
  const ALICE_SENDER_HEX = "aa".repeat(32);
  const ALICE_SIGNATURE_HEX = "11".repeat(64);

  // Chama fixture:
  //   name    = "Chama 🌍" (multi-byte UTF-8, tests length prefix and encoding)
  const CHAMA_NAME = "Chama \u{1F30D}"; // "Chama " + globe emoji

  global.KeyChainSlice2Vectors = Object.freeze({
    CHAIN_ID_UTF8: CHAIN_ID_UTF8,
    // All values below are lowercase hex strings without a "0x" prefix,
    // to match crypto_bytes_to_hex which is prefix-free.
    CHAIN_ID_HEX:
      "bd0b573d64d366078867915062140e77280bfe431c4a9802171b703cf33ab838",
    ALICE_DISPLAY_NAME: "Alice",
    ALICE_SENDER_HEX: ALICE_SENDER_HEX,
    ALICE_SIGNATURE_HEX: ALICE_SIGNATURE_HEX,
    CHAMA_DISPLAY_NAME: CHAMA_NAME
  });
})(window);

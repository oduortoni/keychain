/*
 *
 * Golden bytes for the transfer transaction. Same regeneration policy as
 * encoding-vectors.js: values are produced by running the encoder, not
 * written by hand. CHAIN_ID_HEX matches the finalized encoding-vectors.js fixture.
 */
(function initSlice3Vectors(global) {
  "use strict";

  global.KeyChainSlice3Vectors = Object.freeze({
    CHAIN_ID_UTF8: "keychain-local-dev-v1",
    ALICE_SENDER_HEX:  "aa".repeat(32),
    BOB_RECIPIENT_HEX: "bb".repeat(32),
    SIGNATURE_HEX:     "11".repeat(64),
    TRANSFER_VALUE:    30n,
    TRANSFER_NONCE:    0,
    // Populated on first run; the test asserts equality against the
    // runtime encoder's output.
    TRANSFER_PREIMAGE_HEX: "",   // fill from first run
    TRANSFER_SIGNED_HEX:   "",   // fill from first run
    TRANSFER_HASH_HEX:     ""    // fill from first run
  });
})(window);

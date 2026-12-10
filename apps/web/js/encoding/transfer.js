/*
 * KeyChain transfer payload codec (shape).
 *
 * payload := payload_version(u8) || recipient(32 bytes)
 *
 * payload_version is 0x01 for the current schema. A future schema change
 * bumps this byte; older decoders reject unknown versions with
 * TX_UNKNOWN_PAYLOAD_VERSION, so a transaction never acquires a different
 * meaning because a future implementation interprets its bytes differently.
 *
 * The recipient is a raw 32-byte address (no length prefix) — the fixed
 * size is its own framing. Transfers to "contract addresses" are not
 * distinguished from transfers to any other address in Slice 3 (C1);
 * whether a recipient with code accepts value is a Slice 5+ concern.
 */
(function initTransferPayload(global) {
  "use strict";

  const TRANSFER_PAYLOAD_VERSION = 0x01;
  const RECIPIENT_BYTES = 32;

  function encode_transfer_payload(recipientBytes) {
    if (!(recipientBytes instanceof Uint8Array) || recipientBytes.length !== RECIPIENT_BYTES) {
      var e = new Error("TX_INVALID_RECIPIENT: recipient must be Uint8Array(32)");
      e.code = "TX_INVALID_RECIPIENT";
      throw e;
    }
    const out = new Uint8Array(1 + RECIPIENT_BYTES);
    out[0] = TRANSFER_PAYLOAD_VERSION;
    out.set(recipientBytes, 1);
    return out;
  }

  function decode_transfer_payload(payloadBytes) {
    if (!(payloadBytes instanceof Uint8Array)) {
      var e1 = new Error("TX_MALFORMED_PAYLOAD: payload must be Uint8Array");
      e1.code = "TX_MALFORMED_PAYLOAD";
      throw e1;
    }
    if (payloadBytes.length !== 1 + RECIPIENT_BYTES) {
      var e2 = new Error(
        "TX_MALFORMED_PAYLOAD: expected " + (1 + RECIPIENT_BYTES) +
        " bytes, got " + payloadBytes.length
      );
      e2.code = "TX_MALFORMED_PAYLOAD";
      throw e2;
    }
    const version = payloadBytes[0];
    if (version !== TRANSFER_PAYLOAD_VERSION) {
      var e3 = new Error("TX_UNKNOWN_PAYLOAD_VERSION: " + version);
      e3.code = "TX_UNKNOWN_PAYLOAD_VERSION";
      throw e3;
    }
    return Object.freeze({
      kind: "transfer",
      recipient: payloadBytes.slice(1, 1 + RECIPIENT_BYTES)
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.transfer = Object.freeze({
    TRANSFER_PAYLOAD_VERSION,
    RECIPIENT_BYTES,
    encode_transfer_payload,
    decode_transfer_payload
  });
})(window);

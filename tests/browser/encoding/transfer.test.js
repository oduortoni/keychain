(function registerTransferPayloadTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;
  let K;

  tests.registerSuite("Transfer payload", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/encoding/transfer.js"
  ], function (suite) {
    K = global.KeyChain;

    function hex(u8) { return K.crypto_bytes_to_hex(u8); }
    function fromHex(h) { return K.crypto_hex_to_bytes(h); }

    suite.register("shape: version byte then recipient", function () {
      const recipient = fromHex("bb".repeat(32));
      const payload = K.transfer.encode_transfer_payload(recipient);
      tests.assertEqual(payload.length, 33);
      tests.assertEqual(payload[0], 0x01);
      tests.assertEqual(hex(payload.slice(1)), "bb".repeat(32));
    });

    suite.register("rejects wrong recipient length", function () {
      let threw = false;
      try { K.transfer.encode_transfer_payload(new Uint8Array(31)); }
      catch (e) { threw = e.code === "TX_INVALID_RECIPIENT"; }
      tests.assert(threw);
    });

    suite.register("round-trips", function () {
      const recipient = fromHex("cc".repeat(32));
      const payload = K.transfer.encode_transfer_payload(recipient);
      const decoded = K.transfer.decode_transfer_payload(payload);
      tests.assertEqual(decoded.kind, "transfer");
      tests.assertEqual(hex(decoded.recipient), "cc".repeat(32));
    });

    suite.register("rejects wrong payload length", function () {
      let threw = false;
      try { K.transfer.decode_transfer_payload(new Uint8Array(32)); }
      catch (e) { threw = e.code === "TX_MALFORMED_PAYLOAD"; }
      tests.assert(threw);
    });

    suite.register("rejects unknown payload version", function () {
      const p = new Uint8Array(33);
      p[0] = 0x99;
      let threw = false;
      try { K.transfer.decode_transfer_payload(p); }
      catch (e) { threw = e.code === "TX_UNKNOWN_PAYLOAD_VERSION"; }
      tests.assert(threw);
    });
  });
})(window);

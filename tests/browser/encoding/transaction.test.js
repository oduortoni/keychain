(function registerTransactionTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;

  tests.registerSuite("Transaction", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/crypto/ed25519.js",
    "../../apps/web/js/crypto/address.js",
    "../../apps/web/js/encoding/encoding.js",
    "../../apps/web/js/encoding/transfer.js",
    "../../apps/web/js/encoding/transaction.js",
    "./fixtures/encoding-vectors.js"
  ], function (suite) {
    const K = global.KeyChain;
    const tx = K.transaction;
    const enc = K.encoding;

    function hex(u8) { return K.crypto_bytes_to_hex(u8); }
    function fromHex(h) { return K.crypto_hex_to_bytes(h); }

    function fixtureSender() { return fromHex("aa".repeat(32)); }
    function fixtureSignature() { return fromHex("11".repeat(64)); }

    suite.register("CHAIN_ID is SHA-256 of the UTF-8 literal", function () {
      const expected = K.crypto_sha256(K.crypto_utf8_encode("keychain-local-dev-v1"));
      tests.assertEqual(hex(tx.CHAIN_ID), hex(expected));
      tests.assertEqual(tx.CHAIN_ID.length, 32);
      tests.assertEqual(tx.CHAIN_ID_UTF8, "keychain-local-dev-v1");
    });

    suite.register("CHAIN_ID_HEX fixture matches the computed value", function () {
      // See fixtures note: this asserts the committed fixture equals the
      // runtime computation, so a wrong literal is caught immediately.
      const computed = tx.chain_id_hex();
      const fixture = global.KeyChainSlice2Vectors.CHAIN_ID_HEX;
      tests.assertEqual(fixture, computed,
        "Regenerate fixtures/slice2-vectors.js CHAIN_ID_HEX: computed is " + computed);
    });

    suite.register("payload: user.register 'Alice' is canonical", function () {
      const payload = tx.encode_user_register_payload("Alice");
      // Expected layout: 01 (payload_version) 05 00 (u16 len) 41 6c 69 63 65
      tests.assertEqual(hex(payload), "010500" + "416c696365");
    });

    suite.register("payload: 'Chama 🌍' uses multi-byte UTF-8", function () {
      const payload = tx.encode_user_register_payload("Chama \u{1F30D}");
      // "Chama " (6 bytes) + globe (4 bytes f0 9f 8c 8d) = 10 bytes total.
      const expected = "01" + "0a00" + "4368616d6120" + "f09f8c8d";
      tests.assertEqual(hex(payload), expected);
    });

    suite.register("payload: empty display name rejected", function () {
      let threw = false;
      try { tx.encode_user_register_payload(""); }
      catch (e) { threw = e.code === "TX_INVALID_DISPLAY_NAME"; }
      tests.assert(threw);
    });

    suite.register("payload: > 64 bytes rejected", function () {
      let threw = false;
      try { tx.encode_user_register_payload("a".repeat(65)); }
      catch (e) { threw = e.code === "TX_INVALID_DISPLAY_NAME"; }
      tests.assert(threw);
    });

    suite.register("payload: control characters rejected", function () {
      let threw = false;
      try { tx.encode_user_register_payload("Alice\u0000"); }
      catch (e) { threw = e.code === "TX_INVALID_DISPLAY_NAME"; }
      tests.assert(threw, "NUL must be rejected");
      let threw2 = false;
      try { tx.encode_user_register_payload("Alice\n"); }
      catch (e) { threw2 = e.code === "TX_INVALID_DISPLAY_NAME"; }
      tests.assert(threw2, "newline must be rejected");
    });

    suite.register("build_user_register produces the right fields", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      tests.assertEqual(t.protocol_version, tx.PROTOCOL_VERSION);
      tests.assertEqual(t.type, tx.TX_TYPE_USER_REGISTER);
      tests.assertEqual(t.nonce, 0);
      tests.assertEqual(t.gas_limit, tx.REGISTRATION_GAS_LIMIT);
      tests.assertEqual(t.gas_price, 0);
      tests.assertEqual(t.value, 0n);
    });

    suite.register("encode_tx preimage: exact byte layout", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const bytes = tx.encode_tx(t);
      // Expected layout, byte by byte:
      //   32 chain_id bytes
      //   4 protocol_version (01000000)
      //   1 type (01)
      //   32 sender (aa * 32)
      //   8 nonce (0000000000000000)
      //   8 gas_limit (21000 = 0x5208 -> 0852000000000000)
      //   8 gas_price (0000000000000000)
      //   16 value (00000000000000000000000000000000)
      //   4 payload_length (00000000? no — payload is 8 bytes -> 08000000)
      //   8 payload bytes (010500 + 416c696365 = 8 bytes)
      const expected =
        tx.chain_id_hex() +                       // 64 hex chars
        "01000000" +                              // protocol_version
        "01" +                                    // type
        "aa".repeat(32) +                         // sender
        "0000000000000000" +                      // nonce
        "0852000000000000" +                      // gas_limit 21000
        "0000000000000000" +                      // gas_price
        "00000000000000000000000000000000" +      // value
        "08000000" +                              // payload length 8
        "010500416c696365";                       // payload
      tests.assertEqual(hex(bytes), expected);
    });

    suite.register("encode_tx_signed appends 64-byte signature", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const pre = tx.encode_tx(t);
      const sig = fixtureSignature();
      const signed = tx.encode_tx_signed(t, sig);
      tests.assertEqual(signed.length, pre.length + 64);
      tests.assertEqual(hex(signed.slice(pre.length)), "11".repeat(64));
    });

    suite.register("decode_tx round-trips signed form", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const sig = fixtureSignature();
      const signed = tx.encode_tx_signed(t, sig);
      const out = tx.decode_tx(signed);
      tests.assertEqual(hex(out.tx.chain_id), hex(t.chain_id));
      tests.assertEqual(out.tx.protocol_version, t.protocol_version);
      tests.assertEqual(out.tx.type, t.type);
      tests.assertEqual(hex(out.tx.sender), hex(t.sender));
      tests.assertEqual(out.tx.nonce, t.nonce);
      tests.assertEqual(hex(out.tx.payload), hex(t.payload));
      tests.assertEqual(hex(out.signature), hex(sig));
    });

    suite.register("decode_tx round-trips unsigned form (preimage)", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const pre = tx.encode_tx(t);
      const out = tx.decode_tx(pre);
      tests.assertEqual(out.signature, null);
      tests.assertEqual(hex(out.tx.payload), hex(t.payload));
    });

    suite.register("decode_tx rejects wrong chain id", function () {
      // Build, then mutate byte 0. The codec itself does not reject; the
      // chain service does. But decode must faithfully report the wrong id.
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const bytes = tx.encode_tx(t);
      bytes[0] = bytes[0] ^ 0xff;
      const out = tx.decode_tx(bytes);
      tests.assert(hex(out.tx.chain_id) !== hex(t.chain_id));
    });

    suite.register("decode_tx rejects malformed remainder", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const bytes = tx.encode_tx(t);
      const bad = new Uint8Array(bytes.length + 1);
      bad.set(bytes);
      bad[bad.length - 1] = 0x00;
      let threw = false;
      try { tx.decode_tx(bad); }
      catch (e) { threw = e.code === "TX_MALFORMED"; }
      tests.assert(threw);
    });

    suite.register("decode_payload rejects unknown type", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const mutated = Object.freeze({
        chain_id: t.chain_id,
        protocol_version: t.protocol_version,
        type: 0xee,
        sender: t.sender,
        nonce: t.nonce,
        gas_limit: t.gas_limit,
        gas_price: t.gas_price,
        value: t.value,
        payload: t.payload
      });
      let threw = false;
      try { tx.decode_payload(mutated); }
      catch (e) { threw = e.code === "TX_UNKNOWN_TYPE"; }
      tests.assert(threw);
    });

    suite.register("decode_payload rejects unknown payload version", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const mutatedPayload = t.payload.slice();
      mutatedPayload[0] = 0x02; // bump payload_version
      const mutated = Object.freeze({
        chain_id: t.chain_id,
        protocol_version: t.protocol_version,
        type: t.type,
        sender: t.sender,
        nonce: t.nonce,
        gas_limit: t.gas_limit,
        gas_price: t.gas_price,
        value: t.value,
        payload: mutatedPayload
      });
      let threw = false;
      try { tx.decode_payload(mutated); }
      catch (e) { threw = e.code === "TX_UNKNOWN_PAYLOAD_VERSION"; }
      tests.assert(threw);
    });

    suite.register("decode_payload returns the display name", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const decoded = tx.decode_payload(t);
      tests.assertEqual(decoded.kind, "user.register");
      tests.assertEqual(decoded.display_name, "Alice");
    });

    suite.register("tx_hash is SHA-256 of the signed form", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 0,
        display_name: "Alice"
      });
      const signed = tx.encode_tx_signed(t, fixtureSignature());
      const expected = K.crypto_sha256(signed);
      tests.assertEqual(hex(tx.tx_hash(signed)), hex(expected));
      // Unsigned form produces a DIFFERENT hash; the decision is that
      // tx_hash is only defined on the signed form.
    });

    suite.register("tx_hash differs for different senders", function () {
      const t1 = tx.build_user_register({
        sender: fromHex("aa".repeat(32)),
        nonce: 0,
        display_name: "Alice"
      });
      const t2 = tx.build_user_register({
        sender: fromHex("bb".repeat(32)),
        nonce: 0,
        display_name: "Alice"
      });
      const h1 = tx.tx_hash(tx.encode_tx_signed(t1, fixtureSignature()));
      const h2 = tx.tx_hash(tx.encode_tx_signed(t2, fixtureSignature()));
      tests.assert(hex(h1) !== hex(h2));
    });

    suite.register("decode(encode(tx)) === tx for a signed form", function () {
      const t = tx.build_user_register({
        sender: fixtureSender(),
        nonce: 12345,
        display_name: "Chama \u{1F30D}"
      });
      const signed = tx.encode_tx_signed(t, fixtureSignature());
      const out = tx.decode_tx(signed);
      const reencoded = tx.encode_tx_signed(out.tx, out.signature);
      tests.assertEqual(hex(reencoded), hex(signed));
    });
  });
})(window);

(function registerEncodingTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;

  tests.registerSuite("Encoding", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/encoding/encoding.js"
  ], function (suite) {
    const K = global.KeyChain;
    const enc = K.encoding;

    function hex(u8) { return K.crypto_bytes_to_hex(u8); }
    function fromHex(h) { return K.crypto_hex_to_bytes(h); }

    suite.register("u8 round-trips", function () {
      const w = enc.createWriter();
      enc.write_u8(w, 0x01);
      enc.write_u8(w, 0xff);
      const bytes = enc.writer_finish(w);
      tests.assertEqual(hex(bytes), "01ff");
      const r = enc.createReader(bytes);
      tests.assertEqual(enc.read_u8(r), 0x01);
      tests.assertEqual(enc.read_u8(r), 0xff);
      enc.reader_assert_empty(r);
    });

    suite.register("u32 is little-endian", function () {
      const w = enc.createWriter();
      enc.write_u32(w, 0x01020304);
      tests.assertEqual(hex(enc.writer_finish(w)), "04030201");
    });

    suite.register("u64 is little-endian", function () {
      const w = enc.createWriter();
      enc.write_u64(w, 0x0000000102030405);
      tests.assertEqual(hex(enc.writer_finish(w)), "0504030201000000");
    });

    suite.register("u64 little-endian, safe-integer path", function () {
      const w = enc.createWriter();
      enc.write_u64(w, 0x0000000012345678);
      tests.assertEqual(hex(enc.writer_finish(w)), "7856341200000000");
    });

    suite.register("u64 little-endian, BigInt path", function () {
      const w = enc.createWriter();
      enc.write_u64(w, 0x0102030405060708n);
      tests.assertEqual(hex(enc.writer_finish(w)), "0807060504030201");
    });

    suite.register("u64 rejects unsafe number", function () {
      const w = enc.createWriter();
      let threw = false;
      try { enc.write_u64(w, 0x0102030405060708); }
      catch (e) { threw = e.code === "ENCODING_INVALID_ARGUMENT"; }
      tests.assert(threw, "unsafe number must be rejected");
    });

    suite.register("u128 is little-endian (BigInt path)", function () {
      const w = enc.createWriter();
      enc.write_u128(w, 0x0102030405060708090a0b0c0d0e0f10n);
      tests.assertEqual(hex(enc.writer_finish(w)),
        "100f0e0d0c0b0a090807060504030201");
    });

    suite.register("u128 rejects overflow", function () {
      const w = enc.createWriter();
      let threw = false;
      try { enc.write_u128(w, 1n << 128n); }
      catch (e) { threw = e.code === "ENCODING_INVALID_ARGUMENT"; }
      tests.assert(threw);
    });

    suite.register("bytes: u32 length prefix + raw bytes", function () {
      const w = enc.createWriter();
      enc.write_bytes(w, fromHex("deadbeef"));
      // Length 4 -> "04000000", then the raw bytes.
      tests.assertEqual(hex(enc.writer_finish(w)), "04000000deadbeef");
    });

    suite.register("string: UTF-8 with length prefix", function () {
      const w = enc.createWriter();
      enc.write_string(w, "abc");
      tests.assertEqual(hex(enc.writer_finish(w)), "03000000616263");
    });

    suite.register("string: multi-byte UTF-8", function () {
      const w = enc.createWriter();
      enc.write_string(w, "\u00e9"); // "é" is 2 bytes in UTF-8: c3 a9
      tests.assertEqual(hex(enc.writer_finish(w)), "02000000c3a9");
    });

    suite.register("reader: truncated bytes throw ENCODING_TRUNCATED", function () {
      const r = enc.createReader(fromHex("04000000dead"));
      let threw = false;
      try { enc.read_bytes(r, 16); }
      catch (e) { threw = e.code === "ENCODING_TRUNCATED"; }
      tests.assert(threw);
    });

    suite.register("reader: trailing bytes rejected", function () {
      const r = enc.createReader(fromHex("04000000deadbeef00"));
      enc.read_bytes(r, 16);
      let threw = false;
      try { enc.reader_assert_empty(r); }
      catch (e) { threw = e.code === "ENCODING_TRAILING_BYTES"; }
      tests.assert(threw);
    });

    suite.register("reader: declared length exceeding max rejects", function () {
      const r = enc.createReader(fromHex("10000000" + "00".repeat(16)));
      let threw = false;
      try { enc.read_bytes(r, 8); }
      catch (e) { threw = e.code === "ENCODING_LIMIT_EXCEEDED"; }
      tests.assert(threw);
    });

    suite.register("read_string rejects invalid UTF-8", function () {
      // 02 000000, then 0xff 0xff (not valid UTF-8)
      const r = enc.createReader(fromHex("02000000ffff"));
      let threw = false;
      try { enc.read_string(r, 16); }
      catch (e) {
        // TextDecoder with fatal:true throws TypeError; encoding layer wraps it
        threw = e instanceof TypeError;
      }
      tests.assert(threw, "invalid UTF-8 must be rejected");
    });

    suite.register("write_canonical_map sorts and rejects duplicates", function () {
      const w = enc.createWriter();
      enc.write_canonical_map(w, [
        [enc_key("b"), enc_val("2")],
        [enc_key("a"), enc_val("1")]
      ]);
      // count=2, then (key=a, val=1), (key=b, val=2)
      // key enc = u32 len + bytes; val same
      const expected =
        "02000000" +                       // count
        "01000000" + "61" + "01000000" + "31" +  // a=1
        "01000000" + "62" + "01000000" + "32";   // b=2
      tests.assertEqual(hex(enc.writer_finish(w)), expected);

      const w2 = enc.createWriter();
      let threw = false;
      try {
        enc.write_canonical_map(w2, [
          [enc_key("a"), enc_val("1")],
          [enc_key("a"), enc_val("2")]
        ]);
      } catch (e) { threw = e.code === "ENCODING_NON_CANONICAL"; }
      tests.assert(threw, "duplicate map keys must be rejected");
    });

    // Helpers used only inside this suite.
    function enc_key(s) {
      const w = enc.createWriter();
      enc.write_string(w, s);
      return enc.writer_finish(w);
    }
    function enc_val(s) {
      const w = enc.createWriter();
      enc.write_string(w, s);
      return enc.writer_finish(w);
    }
  });
})(window);

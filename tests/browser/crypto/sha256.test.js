
(function registerSha256Tests(global) {
  "use strict";

  const tests = global.KeyChainBrowserTests;

  function toHex(bytes) {
    let result = "";

    for (let i = 0; i < bytes.length; i++) {
      result += bytes[i].toString(16).padStart(2, "0");
    }

    return result;
  }

  function bytesFromHex(hex) {
    const bytes = new Uint8Array(hex.length / 2);

    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }

    return bytes;
  }

  tests.registerSuite(
    "SHA-256",
    [
      "../../apps/web/js/crypto/sha256.js"
    ],
    function (tests) {
      const KeyChain = global.KeyChain;

      tests.register("exports the SHA-256 public API", async function () {
        tests.assertEqual(
          typeof KeyChain.crypto_sha256,
          "function",
          "SHA-256 function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_sha256_init,
          "function",
          "SHA-256 initialization function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_sha256_update,
          "function",
          "SHA-256 update function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_sha256_final,
          "function",
          "SHA-256 finalization function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_utf8_encode,
          "function",
          "UTF-8 encoder."
        );
      });

      tests.register("hashes an empty byte array correctly", async function () {
        const digest = KeyChain.crypto_sha256(new Uint8Array(0));

        tests.assertEqual(digest.length, 32, "Digest length.");

        tests.assertEqual(
          toHex(digest),
          "e3b0c44298fc1c149afbf4c8996fb924" +
            "27ae41e4649b934ca495991b7852b855",
          "Empty SHA-256 digest."
        );
      });

      tests.register("hashes abc correctly", async function () {
        const input = KeyChain.crypto_utf8_encode("abc");
        const digest = KeyChain.crypto_sha256(input);

        tests.assertEqual(
          toHex(digest),
          "ba7816bf8f01cfea414140de5dae2223" +
            "b00361a396177a9cb410ff61f20015ad",
          "SHA-256 digest for abc."
        );
      });

      tests.register("hashes a longer standard test vector correctly", async function () {
        const input = KeyChain.crypto_utf8_encode(
          "The quick brown fox jumps over the lazy dog"
        );

        const digest = KeyChain.crypto_sha256(input);

        tests.assertEqual(
          toHex(digest),
          "d7a8fbb307d7809469ca9abcb0082e4f" +
            "8d5651e46d3cdb762d02d0bf37c9e592",
          "SHA-256 digest for the quick brown fox."
        );
      });

      tests.register("returns a 32-byte digest", async function () {
        const input = KeyChain.crypto_utf8_encode("KeyChain");
        const digest = KeyChain.crypto_sha256(input);

        tests.assertEqual(
          digest instanceof Uint8Array,
          true,
          "Digest must be a Uint8Array."
        );

        tests.assertEqual(digest.length, 32, "Digest must contain 32 bytes.");
      });

      tests.register("produces the same digest for repeated input", async function () {
        const input = KeyChain.crypto_utf8_encode("repeatable input");

        const first = KeyChain.crypto_sha256(input);
        const second = KeyChain.crypto_sha256(input);

        tests.assertEqual(
          toHex(first),
          toHex(second),
          "Repeated hashing must be deterministic."
        );
      });

      tests.register("does not mutate the input byte array", async function () {
        const input = KeyChain.crypto_utf8_encode("unchanged input");
        const original = input.slice();

        KeyChain.crypto_sha256(input);

        tests.assertEqual(
          toHex(input),
          toHex(original),
          "Hashing must not modify the input."
        );
      });

      tests.register("incremental hashing matches one-shot hashing", async function () {
        const input = KeyChain.crypto_utf8_encode(
          "The same message split into several chunks"
        );

        const expected = KeyChain.crypto_sha256(input);
        const context = KeyChain.crypto_sha256_init();

        KeyChain.crypto_sha256_update(
          context,
          input.slice(0, 9)
        );

        KeyChain.crypto_sha256_update(
          context,
          input.slice(9, 21)
        );

        KeyChain.crypto_sha256_update(
          context,
          input.slice(21)
        );

        const actual = KeyChain.crypto_sha256_final(context);

        tests.assertEqual(
          toHex(actual),
          toHex(expected),
          "Incremental and one-shot digests must match."
        );
      });

      tests.register("incremental hashing handles a single chunk", async function () {
        const input = KeyChain.crypto_utf8_encode("single chunk");
        const expected = KeyChain.crypto_sha256(input);

        const context = KeyChain.crypto_sha256_init();

        KeyChain.crypto_sha256_update(context, input);

        const actual = KeyChain.crypto_sha256_final(context);

        tests.assertEqual(
          toHex(actual),
          toHex(expected),
          "Single-chunk incremental digest."
        );
      });

      tests.register("UTF-8 encoder handles ordinary ASCII text", async function () {
        const encoded = KeyChain.crypto_utf8_encode("abc");

        tests.assertEqual(
          toHex(encoded),
          "616263",
          "ASCII UTF-8 encoding."
        );
      });

      tests.register("UTF-8 encoder handles a multi-byte character", async function () {
        const encoded = KeyChain.crypto_utf8_encode("é");

        tests.assertEqual(
          toHex(encoded),
          "c3a9",
          "UTF-8 encoding of é."
        );
      });

      tests.register("UTF-8 encoder handles supplementary Unicode characters", async function () {
        const encoded = KeyChain.crypto_utf8_encode("😀");

        tests.assertEqual(
          toHex(encoded),
          "f09f9880",
          "UTF-8 encoding of a supplementary Unicode character."
        );
      });
    }
  );
})(window);

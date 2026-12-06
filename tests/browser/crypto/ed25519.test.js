
(function registerEd25519Tests(global) {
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

  async function expectThrows(fn, expectedMessage) {
    let thrown = false;

    try {
      await fn();
    } catch (error) {
      thrown = true;

      if (expectedMessage) {
        tests.assertEqual(
          error.message,
          expectedMessage,
          "Unexpected error message."
        );
      }
    }

    tests.assertEqual(thrown, true, "Expected the function to throw.");
  }

  tests.registerSuite(
    "Ed25519",
    [
      "../../apps/web/js/crypto/sha256.js",
      "../../apps/web/js/crypto/ed25519.js"
    ],
    function (tests) {
      const KeyChain = global.KeyChain;

      const seed = bytesFromHex(
        "9d61b19deffd5a60ba844af492ec2cc4" +
          "4449c5697b326919703bac031cae7f60"
      );

      const expectedPublicKey =
        "d75a980182b10ab7d54bfed3c964073a" +
        "0ee172f3daa62325af021a68f707511a";

      const expectedSignature =
        "e5564300c360ac729086e2cc806e828a" +
        "84877f1eb8e5d974d873e06522490155" +
        "5fb8821590a33bacc61e39701cf9b46b" +
        "d25bf5f0595bbe24655141438e7a100b";

      tests.register("exports the Ed25519 public API", async function () {
        tests.assertEqual(
          typeof KeyChain.crypto_ed25519_keypair_generate,
          "function",
          "Keypair generation function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_ed25519_keypair_from_seed,
          "function",
          "Keypair-from-seed function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_ed25519_public_from_private,
          "function",
          "Public-key derivation function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_ed25519_sign,
          "function",
          "Signing function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_ed25519_verify,
          "function",
          "Verification function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_bytes_to_hex,
          "function",
          "Bytes-to-hex function."
        );

        tests.assertEqual(
          typeof KeyChain.crypto_hex_to_bytes,
          "function",
          "Hex-to-bytes function."
        );
      });

      tests.register("derives a keypair from a 32-byte seed", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        tests.assertEqual(
          keypair.private instanceof Uint8Array,
          true,
          "Private key must be a Uint8Array."
        );

        tests.assertEqual(
          keypair.public instanceof Uint8Array,
          true,
          "Public key must be a Uint8Array."
        );

        tests.assertEqual(keypair.private.length, 32, "Private key length.");
        tests.assertEqual(keypair.public.length, 32, "Public key length.");
      });

      tests.register("preserves the supplied seed as the private key", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        tests.assertEqual(
          toHex(keypair.private),
          toHex(seed),
          "Private key must contain the original seed."
        );
      });

      tests.register("does not retain the caller's seed array", async function () {
        const input = seed.slice();
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(input);

        input.fill(0);

        tests.assertEqual(
          toHex(keypair.private),
          toHex(seed),
          "The returned private key must be an independent copy."
        );
      });

      tests.register("derives the RFC 8032 public key from the known seed", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        tests.assertEqual(
          toHex(keypair.public),
          expectedPublicKey,
          "RFC 8032 public key."
        );
      });

      tests.register("derives the same public key from the private seed", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        const publicKey = await KeyChain.crypto_ed25519_public_from_private(
          keypair.private
        );

        tests.assertEqual(
          toHex(publicKey),
          toHex(keypair.public),
          "Public-key derivation must be deterministic."
        );
      });

      tests.register("derives the same keypair from the same seed", async function () {
        const first = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const second = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        tests.assertEqual(
          toHex(first.private),
          toHex(second.private),
          "Private keys must match."
        );

        tests.assertEqual(
          toHex(first.public),
          toHex(second.public),
          "Public keys must match."
        );
      });

      tests.register("rejects a seed with the wrong length", async function () {
        await expectThrows(
          function () {
            return KeyChain.crypto_ed25519_keypair_from_seed(new Uint8Array(31));
          },
          "CRYPTO_INVALID_KEY"
        );
      });

      tests.register("rejects a non-byte-array seed", async function () {
        await expectThrows(
          function () {
            return KeyChain.crypto_ed25519_keypair_from_seed("not a seed");
          },
          "CRYPTO_INVALID_KEY"
        );
      });

      tests.register("rejects a private key with the wrong length", async function () {
        await expectThrows(
          function () {
            return KeyChain.crypto_ed25519_public_from_private(new Uint8Array(31));
          },
          "CRYPTO_INVALID_KEY"
        );
      });

      tests.register("generates a keypair with correctly sized keys", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_generate();

        tests.assertEqual(keypair.private.length, 32, "Generated private key length.");
        tests.assertEqual(keypair.public.length, 32, "Generated public key length.");

        tests.assertEqual(
          keypair.private instanceof Uint8Array,
          true,
          "Generated private key type."
        );

        tests.assertEqual(
          keypair.public instanceof Uint8Array,
          true,
          "Generated public key type."
        );
      });

      tests.register("signs the RFC 8032 empty-message test vector", async function () {
        const signature = await KeyChain.crypto_ed25519_sign(
          seed,
          new Uint8Array(0)
        );

        tests.assertEqual(signature.length, 64, "Signature length.");

        tests.assertEqual(
          toHex(signature),
          expectedSignature,
          "RFC 8032 signature."
        );
      });

      tests.register("produces a 64-byte signature", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const message = new Uint8Array([1, 2, 3, 4]);

        const signature = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          message
        );

        tests.assertEqual(
          signature instanceof Uint8Array,
          true,
          "Signature must be a Uint8Array."
        );

        tests.assertEqual(signature.length, 64, "Signature must be 64 bytes.");
      });

      tests.register("produces deterministic signatures for the same input", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const message = new Uint8Array([1, 2, 3, 4]);

        const first = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          message
        );

        const second = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          message
        );

        tests.assertEqual(
          toHex(first),
          toHex(second),
          "Ed25519 signatures must be deterministic."
        );
      });

      tests.register("verifies a valid signature", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const message = new Uint8Array([1, 2, 3, 4]);

        const signature = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          message
        );

        const valid = await KeyChain.crypto_ed25519_verify(
          keypair.public,
          message,
          signature
        );

        tests.assertEqual(
          valid,
          true,
          "A valid signature must verify."
        );
      });

      tests.register("rejects a signature for a different message", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        const originalMessage = new Uint8Array([1, 2, 3, 4]);
        const differentMessage = new Uint8Array([1, 2, 3, 5]);

        const signature = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          originalMessage
        );

        const valid = await KeyChain.crypto_ed25519_verify(
          keypair.public,
          differentMessage,
          signature
        );

        tests.assertEqual(
          valid,
          false,
          "A signature must not verify against a different message."
        );
      });

      tests.register("rejects a signature modified after signing", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const message = new Uint8Array([1, 2, 3, 4]);

        const signature = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          message
        );

        signature[0] ^= 1;

        const valid = await KeyChain.crypto_ed25519_verify(
          keypair.public,
          message,
          signature
        );

        tests.assertEqual(
          valid,
          false,
          "A modified signature must not verify."
        );
      });

      tests.register("rejects a non-canonical signature scalar", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);
        const signature = await KeyChain.crypto_ed25519_sign(
          keypair.private,
          new Uint8Array([1, 2, 3])
        );
        signature.set(
          bytesFromHex(
            "edd3f55c1a631258d69cf7a2def9de14" +
              "00000000000000000000000000000010"
          ),
          32
        );

        tests.assertEqual(
          await KeyChain.crypto_ed25519_verify(
            keypair.public,
            new Uint8Array([1, 2, 3]),
            signature
          ),
          false,
          "S must be less than the Ed25519 group order."
        );
      });

      tests.register("rejects a small-order public key", async function () {
        const identity = new Uint8Array(32);
        identity[0] = 1;

        tests.assertEqual(
          await KeyChain.crypto_ed25519_verify(
            identity,
            new Uint8Array(0),
            new Uint8Array(64)
          ),
          false,
          "Identity public keys must not verify signatures."
        );
      });

      tests.register("rejects verification with a different public key", async function () {
        const first = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        const secondSeed = new Uint8Array(32);
        secondSeed[0] = 1;

        const second = await KeyChain.crypto_ed25519_keypair_from_seed(secondSeed);
        const message = new Uint8Array([1, 2, 3, 4]);

        const signature = await KeyChain.crypto_ed25519_sign(
          first.private,
          message
        );

        const valid = await KeyChain.crypto_ed25519_verify(
          second.public,
          message,
          signature
        );

        tests.assertEqual(
          valid,
          false,
          "A signature must not verify with another public key."
        );
      });

      tests.register("rejects a public key with the wrong length", async function () {
        const valid = await KeyChain.crypto_ed25519_verify(
          new Uint8Array(31),
          new Uint8Array(0),
          new Uint8Array(64)
        );

        tests.assertEqual(valid, false, "Invalid public-key length.");
      });

      tests.register("rejects a signature with the wrong length", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        const valid = await KeyChain.crypto_ed25519_verify(
          keypair.public,
          new Uint8Array(0),
          new Uint8Array(63)
        );

        tests.assertEqual(valid, false, "Invalid signature length.");
      });

      tests.register("rejects a message that is not a byte array or string", async function () {
        const keypair = await KeyChain.crypto_ed25519_keypair_from_seed(seed);

        const valid = await KeyChain.crypto_ed25519_verify(
          keypair.public,
          123,
          new Uint8Array(64)
        );

        tests.assertEqual(valid, false, "Invalid message type.");
      });

      tests.register("rejects an invalid signing message type", async function () {
        await expectThrows(
          function () {
            return KeyChain.crypto_ed25519_sign(seed, 123);
          },
          "CRYPTO_INVALID_ARGUMENT"
        );
      });

      tests.register("converts bytes to hexadecimal and back", async function () {
        const original = new Uint8Array([0, 1, 15, 16, 127, 128, 255]);

        const hex = KeyChain.crypto_bytes_to_hex(original);
        const decoded = KeyChain.crypto_hex_to_bytes(hex);

        tests.assertEqual(
          hex,
          "00010f107f80ff",
          "Hexadecimal representation."
        );

        tests.assertEqual(
          toHex(decoded),
          toHex(original),
          "Decoded bytes must match the original."
        );
      });
    }
  );
})(window);

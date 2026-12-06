/*
 * KeyChain crypto-service contract.
 *
 * A thin, frozen façade over the crypto primitives. Each method mirrors a
 * function from the Development Specification, hence allowing the
 * implementation to change without changing callers.
 *
 * Usage:
 *   const cryptoService = KeyChain.createCryptoService();
 *   const kp = await cryptoService.crypto_keypair_generate();
 *   const sig = await cryptoService.crypto_sign(kp.private, message);
 *   await cryptoService.crypto_verify(kp.public, message, sig); // true
 */
(function initCryptoService(global) {
  "use strict";

  function createCryptoService() {
    function requirePrimitives() {
      const K = global.KeyChain;
      if (!K || !K.crypto_sha256 || !K.crypto_ed25519_sign) {
        throw new Error(
          "Crypto primitives are not loaded. Load crypto/sha256.js, " +
          "crypto/ed25519.js, and crypto/address.js before app.js."
        );
      }
      return K;
    }

    function crypto_sha256(bytes) {
      return requirePrimitives().crypto_sha256(bytes);
    }

    async function crypto_keypair_generate() {
      const K = requirePrimitives();
      const kp = await K.crypto_ed25519_keypair_generate();
      return Object.freeze({ private: kp.private, public: kp.public });
    }

    function crypto_public_from_private(privateKey) {
      return requirePrimitives().crypto_ed25519_public_from_private(privateKey);
    }

    function crypto_address_from_public(publicKey) {
      return requirePrimitives().crypto_address_from_public(publicKey);
    }

    function crypto_sign(privateKey, message) {
      return requirePrimitives().crypto_ed25519_sign(privateKey, message);
    }

    function crypto_verify(publicKey, message, signature) {
      return requirePrimitives().crypto_ed25519_verify(publicKey, message, signature);
    }

    function bytesToHex(bytes) {
      return requirePrimitives().crypto_bytes_to_hex(bytes);
    }
    function hexToBytes(hex) {
      return requirePrimitives().crypto_hex_to_bytes(hex);
    }

    return Object.freeze({
      crypto_sha256,
      crypto_keypair_generate,
      crypto_public_from_private,
      crypto_address_from_public,
      crypto_sign,
      crypto_verify,
      bytesToHex,
      hexToBytes
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createCryptoService = createCryptoService;
})(window);

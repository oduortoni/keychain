/*
 * KeyChain keystore-service contract.
 *
 * Passphrase-encrypted wallet storage. Wallets are kept in localStorage,
 * encrypted at rest with AES-GCM under a PBKDF2-derived key. The plaintext
 * private key never leaves the service: signing is done inside.
 *
 * Usage:
 *   const keystore = KeyChain.createKeystoreService(cryptoService);
 *   const wallet = await keystore.keystore_create("passphrase", "My wallet");
 *   const sigHex = await keystore.keystore_sign("passphrase", wallet.addressHex, "hello");
 */
(function initKeystoreService(global) {
  "use strict";

  const STORAGE_KEY = "keychain.slice1.wallets";
  const FORMAT_VERSION = 1;
  const PBKDF2_ITERATIONS = 100000;
  const SALT_BYTES = 16;
  const IV_BYTES = 12;

  function createKeystoreService(cryptoService, options) {
    if (!cryptoService) {
      throw new Error("A crypto service is required.");
    }
    options = options || {};
    const storage = options.storage || global.localStorage;
    if (!storage) throw new Error("Keystore storage is unavailable.");
    if (!global.crypto || !global.crypto.subtle) {
      throw new Error("WebCrypto is unavailable; cannot encrypt keys at rest.");
    }

    function loadAll() {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        if (
          !Array.isArray(parsed) ||
          parsed.some(w => !w || w.version !== FORMAT_VERSION)
        ) {
          throw new Error("Stored wallet data has an unsupported format.");
        }
        return parsed;
      } catch (e) {
        throw new Error("Stored wallet data is invalid.", { cause: e });
      }
    }

    function saveAll(wallets) {
      storage.setItem(STORAGE_KEY, JSON.stringify(wallets));
    }

    async function deriveKey(passphrase, salt) {
      const enc = new TextEncoder();
      const baseKey = await global.crypto.subtle.importKey(
        "raw",
        enc.encode(passphrase),
        { name: "PBKDF2" },
        false,
        ["deriveKey"]
      );
      return global.crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        baseKey,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
    }

    function randomBytes(n) {
      const b = new Uint8Array(n);
      global.crypto.getRandomValues(b);
      return b;
    }

    async function encryptPrivate(privateKey, passphrase) {
      const salt = randomBytes(SALT_BYTES);
      const iv = randomBytes(IV_BYTES);
      const key = await deriveKey(passphrase, salt);
      const ct = await global.crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, privateKey);
      return {
        iv: cryptoService.bytesToHex(iv),
        salt: cryptoService.bytesToHex(salt),
        ciphertext: cryptoService.bytesToHex(new Uint8Array(ct))
      };
    }

    async function decryptPrivate(encrypted, passphrase) {
      const salt = cryptoService.hexToBytes(encrypted.salt);
      const iv = cryptoService.hexToBytes(encrypted.iv);
      const ct = cryptoService.hexToBytes(encrypted.ciphertext);
      const key = await deriveKey(passphrase, salt);
      try {
        const pt = await global.crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
        return new Uint8Array(pt);
      } catch (e) {
        throw new Error("KEYSTORE_INVALID_PASSPHRASE");
      }
    }

    async function keystore_create(passphrase, label) {
      if (typeof passphrase !== "string" || passphrase.length < 1) {
        throw new Error("A passphrase is required.");
      }
      const kp = await cryptoService.crypto_keypair_generate();
      const addressBytes = cryptoService.crypto_address_from_public(kp.public);
      const addressHex = cryptoService.bytesToHex(addressBytes);
      const publicKeyHex = cryptoService.bytesToHex(kp.public);

      let encrypted;
      try {
        encrypted = await encryptPrivate(kp.private, passphrase);
      } finally {
        kp.private.fill(0);
      }
      const wallets = loadAll();
      if (wallets.some(w => w.addressHex === addressHex)) {
        throw new Error("A wallet already exists for this address.");
      }
      wallets.push({
        version: FORMAT_VERSION,
        addressHex,
        publicKeyHex,
        label: label || "",
        encrypted
      });
      saveAll(wallets);

      return Object.freeze({
        addressHex,
        publicKeyHex,
        label: label || ""
      });
    }

    async function keystore_import_private_key(passphrase, privateKeyHex, label) {
      const privateKey = cryptoService.hexToBytes(privateKeyHex);
      if (privateKey.length !== 32) throw new Error("Invalid private key length.");
      const pub = await cryptoService.crypto_public_from_private(privateKey);
      const addressBytes = cryptoService.crypto_address_from_public(pub);
      const addressHex = cryptoService.bytesToHex(addressBytes);
      const publicKeyHex = cryptoService.bytesToHex(pub);

      let encrypted;
      try {
        encrypted = await encryptPrivate(privateKey, passphrase);
      } finally {
        privateKey.fill(0);
      }
      const wallets = loadAll();
      if (wallets.some(w => w.addressHex === addressHex)) {
        throw new Error("A wallet already exists for this address.");
      }
      wallets.push({
        version: FORMAT_VERSION,
        addressHex,
        publicKeyHex,
        label: label || "",
        encrypted
      });
      saveAll(wallets);

      return Object.freeze({ addressHex, publicKeyHex, label: label || "" });
    }

    function keystore_list() {
      return Object.freeze(
        loadAll().map(w =>
          Object.freeze({ addressHex: w.addressHex, publicKeyHex: w.publicKeyHex, label: w.label })
        )
      );
    }

    async function keystore_export_public_key(passphrase, addressHex) {
      const w = loadAll().find(x => x.addressHex === addressHex);
      if (!w) throw new Error("Wallet not found.");
      const privateKey = await decryptPrivate(w.encrypted, passphrase);
      privateKey.fill(0);
      return w.publicKeyHex;
    }

    async function keystore_sign(passphrase, addressHex, message) {
      const w = loadAll().find(x => x.addressHex === addressHex);
      if (!w) throw new Error("Wallet not found.");
      const privateKey = await decryptPrivate(w.encrypted, passphrase);
      try {
        const sig = await cryptoService.crypto_sign(privateKey, message);
        return cryptoService.bytesToHex(sig);
      } finally {
        privateKey.fill(0);
      }
    }

    async function keystore_delete(passphrase, addressHex) {
      const wallets = loadAll();
      const idx = wallets.findIndex(x => x.addressHex === addressHex);
      if (idx < 0) throw new Error("Wallet not found.");
      const privateKey = await decryptPrivate(wallets[idx].encrypted, passphrase);
      privateKey.fill(0);
      wallets.splice(idx, 1);
      saveAll(wallets);
    }

    return Object.freeze({
      keystore_create,
      keystore_import_private_key,
      keystore_export_public_key,
      keystore_sign,
      keystore_list,
      keystore_delete
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createKeystoreService = createKeystoreService;
})(window);

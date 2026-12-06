/*
 * Local account registry
 *
 * Account-service contract:
 *   registry.create(passphrase) -> Promise<Account>
 *   registry.get(accountId) -> Promise<Account>
 *   registry.exists(accountId) -> Promise<boolean>
 *
 * Account:
 *   { accountId, address, status, createdAt }
 *
 * The registry requires a keystore service. It creates a wallet and uses its
 * Ed25519-derived address as the account ID while keeping account metadata
 * separate from encrypted wallet storage.
 */
(function initLocalAccountRegistry(global) {
  "use strict";

  const STORAGE_KEY = "keychain.slice1.accounts";

  function createLocalAccountRegistry(keystoreService, options) {
    if (!keystoreService) {
      throw new Error("A keystore service is required.");
    }
    options = options || {};
    const storage = options.storage || global.localStorage;
    if (!storage) throw new Error("Account registry storage is unavailable.");

    function loadAll() {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        if (
          !Array.isArray(parsed) ||
          parsed.some(r =>
            !r || typeof r.accountId !== "string" ||
            typeof r.address !== "string" || typeof r.createdAt !== "string"
          )
        ) {
          throw new Error("Stored account data has an unsupported format.");
        }
        return parsed;
      } catch (e) {
        throw new Error("Stored account data is invalid.", { cause: e });
      }
    }

    function saveAll(records) {
      storage.setItem(STORAGE_KEY, JSON.stringify(records));
    }

    function toAccount(record) {
      return Object.freeze({
        accountId: record.accountId,
        address: record.address,
        status: record.status,
        createdAt: record.createdAt
      });
    }

    async function create(passphrase) {
      if (typeof passphrase !== "string" || passphrase.length < 1) {
        throw new Error(
          "Account creation requires a passphrase."
        );
      }

      const wallet = await keystoreService.keystore_create(passphrase, "Account wallet");
      const accountId = wallet.addressHex;
      const records = loadAll();
      if (records.some(r => r.accountId === accountId)) {
        return toAccount(records.find(r => r.accountId === accountId));
      }
      const record = {
        accountId,
        address: wallet.addressHex,
        status: "created",
        createdAt: new Date().toISOString()
      };
      records.push(record);
      saveAll(records);
      return toAccount(record);
    }

    async function get(accountId) {
      const record = loadAll().find(r => r.accountId === accountId);
      if (!record) throw new Error("Account not found.");
      return toAccount(record);
    }

    async function exists(accountId) {
      return loadAll().some(r => r.accountId === accountId);
    }

    return Object.freeze({ create, get, exists });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createLocalAccountRegistry = createLocalAccountRegistry;
})(window);

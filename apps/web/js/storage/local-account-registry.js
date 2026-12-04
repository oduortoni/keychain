/**
 * Local account registry for Slice 0.
 *
 * This is an emulated account registry. It stores accounts in this browser's
 * localStorage. It implements the same contract that a future KeyChain node
 * will implement.
 *
 * This implementation is intentionally simple. It is not production-ready
 * cryptography, consensus, or secure key management.
 */
(function initLocalAccountRegistry(global) {
  "use strict";

  const STORAGE_KEY = "keychain.slice0.accounts";

  function readAccounts(storage) {
    const raw = storage.getItem(STORAGE_KEY);

    if (!raw) {
      return {};
    }

    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function writeAccounts(storage, accounts) {
    storage.setItem(STORAGE_KEY, JSON.stringify(accounts));
  }

  function createAccountId(cryptoProvider) {
    const bytes = new Uint8Array(32);

    if (!cryptoProvider || !cryptoProvider.getRandomValues) {
      throw new Error("Secure randomness is not available in this browser.");
    }

    cryptoProvider.getRandomValues(bytes);

    return Array.from(bytes)
      .map(function (byte) {
        return byte.toString(16).padStart(2, "0");
      })
      .join("");
  }

  function createLocalAccountRegistry(storage) {
    const accountStorage = storage || global.localStorage;

    async function create() {
      const accounts = readAccounts(accountStorage);
      const accountId = createAccountId(global.crypto);

      const account = {
        accountId: accountId,
        address: accountId,
        status: "created",
        createdAt: new Date().toISOString()
      };

      accounts[accountId] = account;
      writeAccounts(accountStorage, accounts);

      return account;
    }

    async function get(accountId) {
      const accounts = readAccounts(accountStorage);
      const account = accounts[accountId];

      if (!account) {
        throw new Error("Account not found.");
      }

      return account;
    }

    async function exists(accountId) {
      const accounts = readAccounts(accountStorage);
      return Boolean(accounts[accountId]);
    }

    return Object.freeze({
      create,
      get,
      exists
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createLocalAccountRegistry = createLocalAccountRegistry;
})(window);

/**
 * KeyChain account-service contract.
 *
 * The browser interface uses only this object. It does not know whether the
 * account registry is local browser storage, a local development node, or a
 * future KeyChain node.
 *
 * Contract:
 *   accountService.create(passphrase) -> Promise<Account>
 *   accountService.get(accountId) -> Promise<Account>
 *   accountService.exists(accountId) -> Promise<boolean>
 *
 * Account:
 *   {
 *     accountId: string,
 *     address: string,
 *     status: "created",
 *     createdAt: string
 *   }
 */
(function initAccountService(global) {
  "use strict";

  function createAccountService(registry) {
    if (!registry) {
      throw new Error("An account registry is required.");
    }

    async function create(passphrase) {
      const account = await registry.create(passphrase);
      return Object.freeze({
        accountId: account.accountId,
        address: account.address,
        status: account.status,
        createdAt: account.createdAt
      });
    }

    async function get(accountId) {
      if (typeof accountId !== "string" || accountId.length === 0) {
        throw new Error("An account ID is required.");
      }

      const account = await registry.get(accountId);

      return Object.freeze({
        accountId: account.accountId,
        address: account.address,
        status: account.status,
        createdAt: account.createdAt
      });
    }

    async function exists(accountId) {
      if (typeof accountId !== "string" || accountId.length === 0) {
        throw new Error("An account ID is required.");
      }

      return registry.exists(accountId);
    }

    return Object.freeze({
      create,
      get,
      exists
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createAccountService = createAccountService;
})(window);

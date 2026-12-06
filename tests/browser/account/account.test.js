(function registerAccountTests(global) {
  "use strict";

  const tests = global.KeyChainBrowserTests;

  tests.registerSuite(
    "Account",
    [
      "../../apps/web/js/crypto/sha256.js",
      "../../apps/web/js/crypto/ed25519.js",
      "../../apps/web/js/crypto/address.js",
      "../../apps/web/js/services/crypto-service.js",
      "../../apps/web/js/services/keystore-service.js",
      "../../apps/web/js/services/account-service.js",
      "../../apps/web/js/storage/local-account-registry.js",
      "../../apps/web/js/router.js"
    ],
    function (tests) {
      tests.register("creates an account with a 64-character address", async function () {
        const service = tests.createIsolatedAccountService();
        const account = await service.create("account-test-passphrase");

        tests.assertEqual(account.accountId.length, 64, "Account ID length.");
        tests.assertEqual(account.address, account.accountId, "Address must match account ID.");
        tests.assertEqual(account.status, "created", "Account status.");
      });

      tests.register("retrieves the same account after creation", async function () {
        const service = tests.createIsolatedAccountService();
        const created = await service.create("account-test-passphrase");
        const retrieved = await service.get(created.accountId);

        tests.assertEqual(retrieved.accountId, created.accountId, "Account IDs must match.");
        tests.assertEqual(retrieved.address, created.address, "Addresses must match.");
      });

      tests.register("reports that a created account exists", async function () {
        const service = tests.createIsolatedAccountService();
        const account = await service.create("account-test-passphrase");
        const exists = await service.exists(account.accountId);

        tests.assertEqual(exists, true, "Created account must exist.");
      });

      tests.register("reports that an unknown account does not exist", async function () {
        const service = tests.createIsolatedAccountService();
        const exists = await service.exists(
          "0000000000000000000000000000000000000000000000000000000000000000"
        );

        tests.assertEqual(exists, false, "Unknown account must not exist.");
      });

      tests.register("routes account paths and focuses the new page heading", async function () {
        let hashChangeHandler;
        let routedAccountId;
        let focused = false;
        const heading = {
          focus: function () {
            focused = true;
          }
        };
        const root = {
          innerHTML: "",
          querySelector: function () {
            return heading;
          }
        };
        const browser = {
          location: { hash: "#/account/test-account" },
          document: { title: "" },
          addEventListener: function (eventName, handler) {
            tests.assertEqual(eventName, "hashchange", "Router event name.");
            hashChangeHandler = handler;
          }
        };
        const router = global.KeyChain.createRouter(root, browser);

        router.registerFeature({
          routes: [
            {
              path: "/account/:accountId",
              view: function (context) {
                routedAccountId = context.params.accountId;
                return {
                  title: "Account — KeyChain",
                  html: "<h1 tabindex=\"-1\">Your account</h1>"
                };
              }
            }
          ],
          notFound: function () {
            return { title: "Not found", html: "<h1>Not found</h1>" };
          }
        });
        router.start();

        tests.assertEqual(routedAccountId, "test-account", "Route parameter.");
        tests.assertEqual(browser.document.title, "Account — KeyChain", "Document title.");
        tests.assertEqual(focused, true, "Destination heading should receive focus.");

        browser.location.hash = "#/missing";
        hashChangeHandler();
        tests.assertEqual(browser.document.title, "Not found", "Unknown route view.");
      });
    }
  );
})(window);

(function registerWalletTests(global) {
  "use strict";

  const tests = global.KeyChainBrowserTests;

  tests.registerSuite(
    "Wallet",
    [
      "../../apps/web/js/crypto/sha256.js",
      "../../apps/web/js/crypto/ed25519.js",
      "../../apps/web/js/crypto/address.js",
      "../../apps/web/js/services/crypto-service.js",
      "../../apps/web/js/services/keystore-service.js",
      "../../apps/web/js/services/account-service.js",
      "../../apps/web/js/storage/local-account-registry.js",
      "../../apps/web/js/features/wallet/create-wallet-view.js",
      "../../apps/web/js/features/wallet/wallet-view.js",
      "../../apps/web/js/features/wallet/wallet-feature.js"
    ],
    function (tests) {
      tests.register("creates an encrypted wallet and signs a verifiable message", async function () {
        const storage = tests.createMemoryStorage();
        const cryptoService = global.KeyChain.createCryptoService();
        const keystoreService = global.KeyChain.createKeystoreService(
          cryptoService,
          { storage: storage }
        );
        const passphrase = "wallet-test-passphrase";
        const message = "I control this account.";
        const wallet = await keystoreService.keystore_create(passphrase, "Test wallet");

        tests.assertEqual(wallet.addressHex.length, 64, "Wallet address length.");

        const storedWallets = storage.getItem("keychain.slice1.wallets");
        tests.assertEqual(
          storedWallets.includes(passphrase),
          false,
          "Stored wallet data must not include the passphrase."
        );

        const signature = await keystoreService.keystore_sign(
          passphrase,
          wallet.addressHex,
          message
        );
        const publicKeyHex = await keystoreService.keystore_export_public_key(
          passphrase,
          wallet.addressHex
        );
        const publicKey = cryptoService.hexToBytes(publicKeyHex);
        const signatureBytes = cryptoService.hexToBytes(signature);
        const derivedAddress = cryptoService.bytesToHex(
          cryptoService.crypto_address_from_public(publicKey)
        );

        tests.assertEqual(
          derivedAddress,
          wallet.addressHex,
          "Signature key matches displayed address."
        );
        tests.assertEqual(
          await cryptoService.crypto_verify(publicKey, message, signatureBytes),
          true,
          "Signature verifies for the original message."
        );
        tests.assertEqual(
          await cryptoService.crypto_verify(
            publicKey,
            message + " changed",
            signatureBytes
          ),
          false,
          "Signature rejects a modified message."
        );
      });

      tests.register("rejects an incorrect passphrase when signing", async function () {
        const storage = tests.createMemoryStorage();
        const cryptoService = global.KeyChain.createCryptoService();
        const keystoreService = global.KeyChain.createKeystoreService(
          cryptoService,
          { storage: storage }
        );
        const wallet = await keystoreService.keystore_create(
          "correct-test-passphrase",
          "Test wallet"
        );

        let errorMessage = "";
        try {
          await keystoreService.keystore_sign(
            "wrong-test-passphrase",
            wallet.addressHex,
            "message"
          );
        } catch (error) {
          errorMessage = error.message;
        }

        tests.assertEqual(
          errorMessage,
          "KEYSTORE_INVALID_PASSPHRASE",
          "Incorrect passphrases must not unlock a wallet."
        );
      });

      tests.register("exposes a flat wallet feature and routes by hex address", async function () {
        tests.assertEqual(
          typeof global.KeyChain.createWalletFeature,
          "function",
          "Wallet feature factory should be exposed on KeyChain."
        );

        const originalRenderWalletView =
          global.KeyChain.walletViews.renderWalletView;
        const expectedAddress = "ab".repeat(32);
        let receivedAddress = "";
        global.KeyChain.walletViews.renderWalletView = function (
          keystoreService,
          cryptoService,
          address
        ) {
          receivedAddress = address;
          return { title: "Wallet", html: "<h1>Wallet</h1>" };
        };

        try {
          const feature = global.KeyChain.createWalletFeature({
            keystoreService: {},
            cryptoService: {}
          });
          const walletRoute = feature.routes.find(
            function (route) { return route.path === "/wallet/:address"; }
          );
          walletRoute.view({ params: { address: expectedAddress } });
          tests.assertEqual(
            receivedAddress,
            expectedAddress,
            "The URL address parameter reaches the wallet view."
          );
        } finally {
          global.KeyChain.walletViews.renderWalletView = originalRenderWalletView;
        }
      });

      tests.register("navigates to the wallet returned by addressHex", async function () {
        const addressHex = "cd".repeat(32);
        const passphraseInput = { value: "view-test-passphrase" };
        const button = { disabled: false };
        const status = { textContent: "", className: "" };
        let submitHandler;
        let createdWith = "";
        let navigatedTo = "";
        const form = {
          addEventListener: function (eventName, handler) {
            tests.assertEqual(eventName, "submit", "Wallet form event.");
            submitHandler = handler;
          }
        };
        const elements = {
          "#create-wallet-form": form,
          "#create-passphrase": passphraseInput,
          "#create-wallet-button": button,
          "#create-wallet-status": status
        };
        const root = {
          querySelector: function (selector) {
            return elements[selector];
          }
        };
        const keystoreService = {
          keystore_create: async function (passphrase) {
            createdWith = passphrase;
            return { addressHex: addressHex };
          }
        };
        const page = global.KeyChain.walletViews.renderCreateWalletView(
          keystoreService,
          function (path) { navigatedTo = path; }
        );

        page.onMount(root);
        await submitHandler({ preventDefault: function () {} });

        tests.assertEqual(createdWith, "view-test-passphrase", "Create uses the entered passphrase.");
        tests.assertEqual(
          navigatedTo,
          "/wallet/" + addressHex,
          "Create navigates with the wallet's addressHex."
        );
      });

      tests.register("renders the wallet detail page", function () {
        const page = global.KeyChain.walletViews.renderWalletView(
          { keystore_list: function () { return []; } },
          {},
          "ab".repeat(32)
        );
        tests.assert(page.html.indexOf("wallet-balance") >= 0);
      });
    }
  );
})(window);

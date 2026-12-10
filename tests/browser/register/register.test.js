(function registerRegisterTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;

  tests.registerSuite("Register", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/crypto/ed25519.js",
    "../../apps/web/js/crypto/address.js",
    "../../apps/web/js/encoding/encoding.js",
    "../../apps/web/js/encoding/transfer.js",
    "../../apps/web/js/encoding/transaction.js",
    "../../apps/web/js/services/crypto-service.js",
    "../../apps/web/js/services/chain-state.js",
    "../../apps/web/js/services/chain-service.js",
    "../../apps/web/js/features/account/account-view.js",
    "../../apps/web/js/features/wallet/wallet-view.js",
    "../../apps/web/js/features/register/register-view.js",
    "../../apps/web/js/features/register/profile-view.js",
    "../../apps/web/js/features/register/register-feature.js"
  ], function (suite) {
    const K = global.KeyChain;

    function hex(bytes) {
      return K.crypto_bytes_to_hex(bytes);
    }

    async function makeTestWallet(seedByte) {
      const seed = new Uint8Array(32);
      seed[0] = seedByte;
      const keypair = await K.crypto_ed25519_keypair_from_seed(seed);
      const address = K.crypto_address_from_public(keypair.public);
      return {
        seed: seed,
        publicKey: keypair.public,
        addressBytes: address,
        addressHex: hex(address)
      };
    }

    function makeDependencies(wallet, storage) {
      const cryptoService = K.createCryptoService();
      const chainIdHex = K.transaction.chain_id_hex();
      const chainState = K.createChainState(storage, { chainIdHex: chainIdHex });
      const chainService = K.createLocalChainService(chainState, cryptoService, {
        chainIdHex: chainIdHex,
        protocolVersion: K.transaction.PROTOCOL_VERSION,
        resolvePublicKey: function (addressHex) {
          return addressHex === wallet.addressHex ? wallet.publicKey : null;
        },
        now: function () { return "2026-12-10T00:00:00.000Z"; }
      });
      const keystoreService = {
        keystore_list: function () {
          return [{
            addressHex: wallet.addressHex,
            publicKeyHex: hex(wallet.publicKey),
            label: "Test wallet"
          }];
        },
        keystore_sign: async function (passphrase, addressHex, message) {
          if (passphrase !== "test-pass") {
            throw new Error("KEYSTORE_INVALID_PASSPHRASE");
          }
          if (addressHex !== wallet.addressHex) {
            throw new Error("Wallet not found.");
          }
          const signature = await K.crypto_ed25519_sign(wallet.seed, message);
          return hex(signature);
        }
      };

      return {
        chainService: chainService,
        keystoreService: keystoreService
      };
    }

    function makeShimRoot(addressHex) {
      const handlers = Object.create(null);
      const elements = Object.create(null);

      function getElement(id) {
        if (!elements[id]) {
          elements[id] = {
            value: id === "reg-wallet" ? addressHex : "",
            checked: false,
            textContent: "",
            className: "",
            disabled: false,
            parentElement: { classList: { toggle: function () {} } },
            addEventListener: function (type, handler) {
              handlers[id + ":" + type] = handler;
            }
          };
        }
        return elements[id];
      }

      return {
        root: {
          querySelector: function (selector) {
            return getElement(selector.replace(/^#/, ""));
          }
        },
        set: function (id, value) { getElement(id).value = value; },
        check: function (id) { getElement(id).checked = true; },
        element: getElement,
        trigger: function (id, type) {
          const handler = handlers[id + ":" + type];
          return handler ? handler({ preventDefault: function () {} }) : undefined;
        }
      };
    }

    function renderRegisterView(deps, wallet) {
      return K.registerViews.renderRegisterView(deps, {
        params: { addressHex: wallet.addressHex }
      });
    }

    suite.register("checkpoint: register, view profile, and see activity", async function () {
      const wallet = await makeTestWallet(20);
      const deps = makeDependencies(wallet, tests.createMemoryStorage());
      const view = renderRegisterView(deps, wallet);
      const shim = makeShimRoot(wallet.addressHex);
      view.onMount(shim.root);
      shim.set("reg-name", "Alice");
      shim.check("reg-confirm");
      shim.set("reg-pass", "test-pass");

      const previousHash = global.location.hash;
      try {
        await shim.trigger("register-form", "submit");
        await new Promise(function (resolve) { global.setTimeout(resolve, 450); });
        tests.assertEqual(global.location.hash, "#/user/" + wallet.addressHex);
      } finally {
        global.location.hash = previousHash;
      }

      const user = deps.chainService.chain_get_user(wallet.addressHex);
      tests.assert(user !== null, "registration should create a user record");
      tests.assertEqual(user.display_name, "Alice");

      const profile = K.registerViews.renderProfileView(
        { chainService: deps.chainService },
        { params: { addressHex: wallet.addressHex } }
      );
      tests.assert(profile.html.indexOf("Alice") >= 0, "profile should show the name");
      tests.assert(
        profile.html.indexOf(wallet.addressHex) >= 0,
        "profile should show the address"
      );
      tests.assert(profile.html.indexOf("Recent activity") >= 0);
      tests.assert(profile.html.indexOf("user.register") >= 0);
    });

    suite.register("registration requires public-visibility confirmation", async function () {
      const wallet = await makeTestWallet(21);
      const deps = makeDependencies(wallet, tests.createMemoryStorage());
      const shim = makeShimRoot(wallet.addressHex);
      renderRegisterView(deps, wallet).onMount(shim.root);
      shim.set("reg-name", "Alice");
      shim.set("reg-pass", "test-pass");

      await shim.trigger("register-form", "submit");

      tests.assert(
        shim.element("reg-status").textContent.indexOf("publicly visible") >= 0
      );
      tests.assertEqual(deps.chainService.chain_get_user(wallet.addressHex), null);
    });

    suite.register("wrong passphrase is reported without registering", async function () {
      const wallet = await makeTestWallet(22);
      const deps = makeDependencies(wallet, tests.createMemoryStorage());
      const shim = makeShimRoot(wallet.addressHex);
      renderRegisterView(deps, wallet).onMount(shim.root);
      shim.set("reg-name", "Alice");
      shim.check("reg-confirm");
      shim.set("reg-pass", "wrong-pass");

      await shim.trigger("register-form", "submit");

      tests.assertEqual(shim.element("reg-status").textContent, "Incorrect passphrase.");
      tests.assertEqual(deps.chainService.chain_get_user(wallet.addressHex), null);
    });

    suite.register("unregistered and invalid addresses have clear profile states", async function () {
      const wallet = await makeTestWallet(23);
      const deps = makeDependencies(wallet, tests.createMemoryStorage());
      const profile = K.registerViews.renderProfileView(
        { chainService: deps.chainService },
        { params: { addressHex: wallet.addressHex } }
      );
      tests.assert(profile.html.indexOf("has not registered") >= 0);
      tests.assert(profile.html.indexOf(wallet.addressHex) >= 0);
      tests.assert(profile.html.indexOf("#/register/" + wallet.addressHex) >= 0);
      tests.assert(profile.html.indexOf("Recent activity") === -1);

      const invalid = K.registerViews.renderProfileView(
        { chainService: deps.chainService },
        { params: { addressHex: "not-an-address" } }
      );
      tests.assert(invalid.html.indexOf("Invalid address") >= 0);
    });

    suite.register("wallet and account details link to public profiles", async function () {
      const wallet = await makeTestWallet(24);
      const walletView = K.walletViews.renderWalletView(
        { keystore_list: function () { return []; } },
        {},
        wallet.addressHex
      );
      const accountView = K.accountViews.renderAccountView(
        {},
        wallet.addressHex
      );
      const profileUrl = "#/user/" + wallet.addressHex;
      tests.assert(walletView.html.indexOf(profileUrl) >= 0);
      tests.assert(accountView.html.indexOf(profileUrl) >= 0);
    });

    suite.register("register feature exposes registration and profile routes", async function () {
      const wallet = await makeTestWallet(25);
      const deps = makeDependencies(wallet, tests.createMemoryStorage());
      const feature = K.createRegisterFeature(deps);
      const paths = feature.routes.map(function (route) { return route.path; });
      tests.assertEqual(
        paths.join(","),
        "/register,/register/:addressHex,/user/:addressHex"
      );
    });
  });
})(window);

(function initApp(global) {
  "use strict";

  const K = global.KeyChain;
  const cryptoService = K.createCryptoService();
  const keystoreService = K.createKeystoreService(cryptoService);
  const registry = K.createLocalAccountRegistry(keystoreService);
  const accountService = K.createAccountService(registry);
  const appRoot = global.document.getElementById("app");
  const router = K.createRouter(appRoot);
  const DEMO_WALLET_PASSPHRASE = "demo-passphrase";

  // --- chain state and chain service ---
  const chainIdHex = global.KeyChain.transaction.chain_id_hex();
  const chainState = global.KeyChain.createChainState(global.localStorage, {
    chainIdHex: chainIdHex,
    enableDevFaucet: true
  });

  const chainService = K.createLocalChainService(
    chainState,
    cryptoService,
    {
      chainIdHex: chainIdHex,
      protocolVersion: K.transaction.PROTOCOL_VERSION,
      enableDevFaucet: true,
      resolvePublicKey: function (addressHex) {
        const wallets = keystoreService.keystore_list();
        const wallet = wallets.find(function (item) {
          return item.addressHex === addressHex;
        });
        if (!wallet) return null;
        return K.crypto_hex_to_bytes(wallet.publicKeyHex);
      }
    }
  );

  const accountFeature = K.features.account.create({
    accountService: accountService
  });
  const walletFeature = K.createWalletFeature({
    keystoreService: keystoreService,
    cryptoService: cryptoService
  });
  const errorFeature = K.features.error.create();
  const registerFeature = K.createRegisterFeature({
    chainService: chainService,
    keystoreService: keystoreService
  });

  const sendFeature = global.KeyChain.createSendFeature({
    chainService: chainService,
    keystoreService: keystoreService
  });

  router.registerFeature(accountFeature);
  router.registerFeature(walletFeature);
  router.registerFeature(errorFeature);
  router.registerFeature(registerFeature);
  router.registerFeature(sendFeature);

  async function getOrCreateDemoWallet(label) {
    const existing = keystoreService.keystore_list().find(function (wallet) {
      return wallet.label === label;
    });
    if (existing) return existing;
    return keystoreService.keystore_create(DEMO_WALLET_PASSPHRASE, label);
  }

  async function initializeDemoWallets() {
    const alice = await getOrCreateDemoWallet("Demo Alice");
    const bob = await getOrCreateDemoWallet("Demo Bob");
    const faucetAllocations = chainState.chain_state_load().faucet_allocations;
    const aliceAlreadyFunded = faucetAllocations.some(function (allocation) {
      return allocation.addressHex === alice.addressHex &&
        allocation.source === "faucet";
    });

    if (!aliceAlreadyFunded) {
      const result = chainService.chain_dev_faucet(alice.addressHex, 100n);
      if (!result.ok) {
        throw new Error("Could not fund Demo Alice: " + result.error);
      }
    }

    console.info("[KeyChain demo] Alice address:", alice.addressHex);
    console.info("[KeyChain demo] Bob address:", bob.addressHex);
    console.info(
      "[KeyChain demo] Shared passphrase (development only):",
      DEMO_WALLET_PASSPHRASE
    );
    console.info("[KeyChain demo] Send at #/send/" + alice.addressHex);
  }

  initializeDemoWallets()
    .then(function () { router.start(); })
    .catch(function (error) {
      console.error("KeyChain app startup failed:", error);
      appRoot.textContent = "Could not initialize demo wallets. See the browser console.";
    });
})(window);

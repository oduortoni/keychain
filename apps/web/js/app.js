(function initApp(global) {
  "use strict";

  const K = global.KeyChain;
  const cryptoService = K.createCryptoService();
  const keystoreService = K.createKeystoreService(cryptoService);
  const registry = K.createLocalAccountRegistry(keystoreService);
  const accountService = K.createAccountService(registry);
  const router = K.createRouter(
    global.document.getElementById("app")
  );

  const chainIdHex = K.transaction.chain_id_hex();
  const chainState = K.createChainState(global.localStorage, {
    chainIdHex: chainIdHex
  });
  const chainService = K.createLocalChainService(
    chainState,
    cryptoService,
    {
      chainIdHex: chainIdHex,
      protocolVersion: K.transaction.PROTOCOL_VERSION,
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

  router.registerFeature(accountFeature);
  router.registerFeature(walletFeature);
  router.registerFeature(errorFeature);
  router.registerFeature(registerFeature);

  router.start();
})(window);

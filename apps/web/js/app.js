(function initApp(global) {
  "use strict";

  const cryptoService = global.KeyChain.createCryptoService();
  const keystoreService = global.KeyChain.createKeystoreService(cryptoService);
  const registry = global.KeyChain.createLocalAccountRegistry(keystoreService);
  const accountService = global.KeyChain.createAccountService(registry);
  const router = global.KeyChain.createRouter(
    global.document.getElementById("app")
  );

  const accountFeature = global.KeyChain.features.account.create({
    accountService: accountService
  });
  const walletFeature = global.KeyChain.createWalletFeature({
    keystoreService: keystoreService,
    cryptoService: cryptoService
  });
  const errorFeature = global.KeyChain.features.error.create();

  router.registerFeature(accountFeature);
  router.registerFeature(walletFeature);
  router.registerFeature(errorFeature);

  router.start();
})(window);

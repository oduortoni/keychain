(function initApp(global) {
  "use strict";

  const registry = global.KeyChain.createLocalAccountRegistry();
  const accountService = global.KeyChain.createAccountService(registry);
  const router = global.KeyChain.createRouter(
    global.document.getElementById("app")
  );

  const accountFeature = global.KeyChain.features.account.create({
    accountService: accountService
  });
  const errorFeature = global.KeyChain.features.error.create();

  router.registerFeature(accountFeature);
  router.registerFeature(errorFeature);

  router.start();
})(window);

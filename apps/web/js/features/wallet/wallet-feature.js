(function initWalletFeature(global) {
  "use strict";

  function createWalletFeature(dependencies) {
    if (!dependencies || !dependencies.keystoreService || !dependencies.cryptoService) {
      throw new Error("The wallet feature requires keystore and crypto services.");
    }

    const keystoreService = dependencies.keystoreService;
    const cryptoService = dependencies.cryptoService;
    const views = global.KeyChain.walletViews;

    return Object.freeze({
      routes: [
        {
          path: "/",
          view: function (context) {
            return views.renderCreateWalletView(
              keystoreService,
              context.navigate
            );
          }
        },
        {
          path: "/wallet/:address",
          view: function (context) {
            return views.renderWalletView(
              keystoreService,
              cryptoService,
              context.params.address
            );
          }
        }
      ]
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createWalletFeature = createWalletFeature;
})(window);

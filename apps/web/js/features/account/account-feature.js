(function initAccountFeature(global) {
  "use strict";

  function createAccountFeature(dependencies) {
    if (!dependencies || !dependencies.accountService) {
      throw new Error("The account feature requires an account service.");
    }

    const accountService = dependencies.accountService;
    const views = global.KeyChain.accountViews;

    return Object.freeze({
      routes: [
        {
          path: "/account",
          view: function (context) {
            return views.renderCreateAccountView(
              accountService,
              context.navigate
            );
          }
        },
        {
          path: "/account/:accountId",
          view: function (context) {
            return views.renderAccountView(
              accountService,
              context.params.accountId
            );
          }
        }
      ]
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.featureFactories = global.KeyChain.featureFactories || {};
  global.KeyChain.featureFactories.account = createAccountFeature;
})(window);

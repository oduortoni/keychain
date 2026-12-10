(function initSendFeature(global) {
  "use strict";

  function createSendFeature(deps) {
    if (!deps) throw new Error("send feature: dependencies are required");
    if (!deps.chainService) throw new Error("send feature: chainService is required");
    if (!deps.keystoreService) throw new Error("send feature: keystoreService is required");

    const views = global.KeyChain.sendViews;
    if (!views || !views.renderSendView) {
      throw new Error("send feature: send-view.js must load first");
    }

    return {
      routes: [
        { path: "/send", view: function (ctx) {
            return views.renderSendView(
              { chainService: deps.chainService, keystoreService: deps.keystoreService },
              ctx
            );
          }
        },
        { path: "/send/:addressHex", view: function (ctx) {
            return views.renderSendView(
              { chainService: deps.chainService, keystoreService: deps.keystoreService },
              ctx
            );
          }
        }
      ]
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createSendFeature = createSendFeature;
})(window);

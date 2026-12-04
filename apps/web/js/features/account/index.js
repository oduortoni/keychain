(function exposeAccountFeature(global) {
  "use strict";

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.features = global.KeyChain.features || {};
  global.KeyChain.features.account = Object.freeze({
    create: global.KeyChain.featureFactories.account
  });
})(window);

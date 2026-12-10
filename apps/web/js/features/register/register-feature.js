/*
 * Register feature — flat factory, matching the wallet feature's style.
 *
 * Returns a feature object with:
 *   routes: [
 *     { path: "/register",                view: ... },
 *     { path: "/register/:addressHex",    view: ... },
 *     { path: "/user/:addressHex",        view: ... }
 *   ]
 *
 * The router's registerFeature(feature) wires these into hash routing.
 * The views come from register-view.js and profile-view.js, which load
 * before this file.
 */
(function initRegisterFeature(global) {
  "use strict";

  function createRegisterFeature(deps) {
    if (!deps) throw new Error("register feature: dependencies are required");
    if (!deps.chainService) throw new Error("register feature: chainService is required");
    if (!deps.keystoreService) throw new Error("register feature: keystoreService is required");

    const views = global.KeyChain.registerViews;
    if (!views || !views.renderRegisterView || !views.renderProfileView) {
      throw new Error("register feature: register-view.js and profile-view.js must load first");
    }

    const depsForRegister = {
      chainService: deps.chainService,
      keystoreService: deps.keystoreService
    };
    const depsForProfile = {
      chainService: deps.chainService
    };

    return {
      routes: [
        {
          path: "/register",
          view: function (ctx) { return views.renderRegisterView(depsForRegister, ctx); }
        },
        {
          path: "/register/:addressHex",
          view: function (ctx) { return views.renderRegisterView(depsForRegister, ctx); }
        },
        {
          path: "/user/:addressHex",
          view: function (ctx) { return views.renderProfileView(depsForProfile, ctx); }
        }
      ]
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createRegisterFeature = createRegisterFeature;
})(window);

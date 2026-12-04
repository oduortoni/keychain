(function initErrorFeature(global) {
  "use strict";

  function createErrorFeature() {
    const renderErrorView = global.KeyChain.errorViews.renderErrorView;

    function notFoundView() {
      return renderErrorView("The requested page could not be found.");
    }

    return Object.freeze({
      routes: [
        {
          path: "/error",
          view: function (context) {
            return renderErrorView(context.query.get("message"));
          }
        }
      ],
      notFound: notFoundView
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.features = global.KeyChain.features || {};
  global.KeyChain.features.error = Object.freeze({
    create: createErrorFeature
  });
})(window);

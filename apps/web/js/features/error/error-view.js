(function initErrorView(global) {
  "use strict";

  function renderErrorView(message) {
    return {
      title: "Something went wrong — KeyChain",
      html: `
        <header class="page-header">
          <p class="breadcrumb"><a href="#/">KeyChain</a> / Error</p>
          <h1 tabindex="-1">Something went wrong</h1>
          <p class="lede">KeyChain could not complete this action.</p>
        </header>
        <section class="card">
          <p id="error-message" class="error-message"></p>
          <a class="secondary-button" href="#/">Return to KeyChain</a>
        </section>`,
      onMount: function (root) {
        root.querySelector("#error-message").textContent =
          message || "KeyChain could not complete this action.";
      }
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.errorViews = global.KeyChain.errorViews || {};
  global.KeyChain.errorViews.renderErrorView = renderErrorView;
})(window);

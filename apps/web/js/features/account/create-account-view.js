(function initCreateAccountView(global) {
  "use strict";

  function renderCreateAccountView(accountService, navigate) {
    return {
      title: "KeyChain",
      html: `
        <header class="page-header">
          <h1 tabindex="-1">KeyChain</h1>
          <p class="lede">
            Create a KeyChain account to receive a personal account address.
          </p>
        </header>
        <section class="card">
          <h2>Create an account</h2>
          <p>
            Your account address is a public identifier. Keep any wallet recovery
            information private.
          </p>
          <button id="create-account" class="primary-button" type="button">
            Create account
          </button>
          <p id="status" class="status" role="status" aria-live="polite"></p>
        </section>`,
      onMount: function (root) {
        const button = root.querySelector("#create-account");
        const status = root.querySelector("#status");

        button.addEventListener("click", function () {
          button.disabled = true;
          status.textContent = "Creating account…";
          status.className = "status";

          accountService
            .create()
            .then(function (account) {
              navigate("/account/" + encodeURIComponent(account.accountId));
            })
            .catch(function (error) {
              console.error("KeyChain could not create an account.", error);
              button.disabled = false;
              status.textContent =
                "KeyChain could not create an account. Please try again.";
              status.className = "status error";
            });
        });
      }
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.accountViews = global.KeyChain.accountViews || {};
  global.KeyChain.accountViews.renderCreateAccountView = renderCreateAccountView;
})(window);

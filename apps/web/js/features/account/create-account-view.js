(function initCreateAccountView(global) {
  "use strict";

  function renderCreateAccountView(accountService, navigate) {
    return {
      title: "Create an account — KeyChain",
      html: `
        <header class="page-header">
          <h1 tabindex="-1">KeyChain</h1>
          <p class="lede">
            Create a KeyChain account and receive a personal account address.
          </p>
        </header>
        <section class="card">
          <h2>Create an account</h2>
          <p>
            Protect the associated wallet with a passphrase. The account address
            is public; your passphrase is never stored with the wallet.
          </p>
          <form id="create-account-form">
            <label for="account-passphrase">Passphrase</label>
            <input id="account-passphrase" name="passphrase" type="password"
              autocomplete="new-password" required>
            <button id="create-account-button" class="primary-button" type="submit">
              Create account
            </button>
          </form>
          <p id="create-account-status" class="status" role="status" aria-live="polite"></p>
        </section>`,
      onMount: function (root) {
        const button = root.querySelector("#create-account-button");
        const form = root.querySelector("#create-account-form");
        const passphrase = root.querySelector("#account-passphrase");
        const status = root.querySelector("#create-account-status");

        form.addEventListener("submit", function (event) {
          event.preventDefault();
          button.disabled = true;
          status.textContent = "Creating account…";
          status.className = "status";

          accountService
            .create(passphrase.value)
            .then(function (account) {
              navigate("/account/" + encodeURIComponent(account.accountId));
            })
            .catch(function (error) {
              console.error("KeyChain could not create an account.", error);
              button.disabled = false;
              status.textContent =
                "KeyChain could not create an account. Please check your passphrase and try again.";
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

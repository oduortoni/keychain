(function initCreateWalletView(global) {
  "use strict";

  function renderCreateWalletView(keystoreService, navigate) {
    return {
      title: "Create a wallet — KeyChain",
      html: `
        <header class="page-header">
          <h1 tabindex="-1">KeyChain</h1>
          <p class="lede">Create a wallet and protect it with a passphrase.</p>
        </header>
        <section class="card">
          <h2>Create a wallet</h2>
          <p>
            Your wallet address is public. Your passphrase is used locally and
            is never stored with the wallet.
          </p>
          <form id="create-wallet-form">
            <label for="create-passphrase">Passphrase</label>
            <input id="create-passphrase" name="passphrase" type="password"
              autocomplete="new-password" required>
            <button id="create-wallet-button" class="primary-button" type="submit">
              Create wallet
            </button>
          </form>
          <p id="create-wallet-status" class="status" role="status" aria-live="polite"></p>
        </section>`,
      onMount: function (root) {
        const form = root.querySelector("#create-wallet-form");
        const passphraseInput = root.querySelector("#create-passphrase");
        const button = root.querySelector("#create-wallet-button");
        const status = root.querySelector("#create-wallet-status");

        form.addEventListener("submit", async function (event) {
          event.preventDefault();
          button.disabled = true;
          status.textContent = "Creating wallet…";
          status.className = "status";

          try {
            const wallet = await keystoreService.keystore_create(
              passphraseInput.value,
              "Wallet"
            );
            passphraseInput.value = "";
            navigate("/wallet/" + encodeURIComponent(wallet.addressHex));
          } catch (error) {
            console.error("KeyChain could not create a wallet.", error);
            button.disabled = false;
            status.textContent =
              "KeyChain could not create a wallet. Please check your passphrase and try again.";
            status.className = "status error";
          }
        });
      }
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.walletViews = global.KeyChain.walletViews || {};
  global.KeyChain.walletViews.renderCreateWalletView = renderCreateWalletView;
})(window);

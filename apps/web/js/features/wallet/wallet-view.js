(function initWalletView(global) {
  "use strict";

  function setStatus(element, message, kind) {
    element.textContent = message;
    element.className = "status" + (kind ? " " + kind : "");
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderWalletView(keystoreService, cryptoService, address) {
    return {
      title: "Wallet — KeyChain",
      html: `
        <header class="page-header">
          <p class="breadcrumb"><a href="#/">KeyChain</a> / Wallet</p>
          <h1 tabindex="-1">Your wallet</h1>
          <p class="lede">Use your passphrase to unlock this wallet when signing.</p>
        </header>
        <section class="card">
          <h2>Wallet address</h2>
          <p id="wallet-address" class="account-address mono"></p>
          <p><a class="profile-link" href="#/user/${encodeURIComponent(address)}">Public profile</a></p>
          <button id="copy-wallet-address" class="secondary-button" type="button">
            Copy address
          </button>
          <p class="wallet-balance">Balance: <strong>` + escapeHtml(String(global.KeyChain.createChainService ? "" : "")) + `</strong></p>
          <p id="copy-wallet-status" class="status" role="status" aria-live="polite"></p>
        </section>
        <section class="card">
          <h2>Sign a message</h2>
          <p>Enter your passphrase to unlock the wallet for this signature.</p>
          <form id="sign-message-form">
            <label for="sign-passphrase">Passphrase</label>
            <input id="sign-passphrase" name="passphrase" type="password"
              autocomplete="current-password" required>
            <label for="sign-message">Message</label>
            <textarea id="sign-message" name="message" rows="4" required></textarea>
            <button id="sign-message-button" class="primary-button" type="submit">
              Sign message
            </button>
          </form>
          <p id="signature-status" class="status" role="status" aria-live="polite"></p>
          <dl id="signature-result" class="detail-list" hidden>
            <dt>Signature</dt>
            <dd id="signature-value" class="mono"></dd>
            <dt>Verification</dt>
            <dd id="signature-verification"></dd>
            <dt>Modified message</dt>
            <dd id="modified-message-verification"></dd>
          </dl>
        </section>`,
      onMount: function (root) {
        const addressElement = root.querySelector("#wallet-address");
        const copyButton = root.querySelector("#copy-wallet-address");
        const copyStatus = root.querySelector("#copy-wallet-status");
        const signForm = root.querySelector("#sign-message-form");
        const signButton = root.querySelector("#sign-message-button");
        const passphraseInput = root.querySelector("#sign-passphrase");
        const messageInput = root.querySelector("#sign-message");
        const signatureStatus = root.querySelector("#signature-status");
        const signatureResult = root.querySelector("#signature-result");
        const signatureValue = root.querySelector("#signature-value");
        const verification = root.querySelector("#signature-verification");
        const modifiedVerification = root.querySelector(
          "#modified-message-verification"
        );
        const wallet = keystoreService.keystore_list().find(
          function (item) { return item.addressHex === address; }
        );

        if (!wallet) {
          addressElement.textContent = "Unavailable.";
          setStatus(signatureStatus, "Wallet not found.", "error");
          signForm.hidden = true;
        } else {
          addressElement.textContent = wallet.addressHex;
        }

        signForm.addEventListener("submit", async function (event) {
          event.preventDefault();
          signButton.disabled = true;
          signatureResult.hidden = true;
          setStatus(signatureStatus, "Unlocking wallet and signing message…");

          try {
            const passphrase = passphraseInput.value;
            const message = messageInput.value;
            const signatureHex = await keystoreService.keystore_sign(
              passphrase,
              address,
              message
            );
            const publicKeyHex = await keystoreService.keystore_export_public_key(
              passphrase,
              address
            );
            const publicKey = cryptoService.hexToBytes(publicKeyHex);
            const signature = cryptoService.hexToBytes(signatureHex);
            const derivedAddress = cryptoService.bytesToHex(
              cryptoService.crypto_address_from_public(publicKey)
            );
            const valid = derivedAddress === address &&
              await cryptoService.crypto_verify(publicKey, message, signature);
            const modifiedMessageValid = await cryptoService.crypto_verify(
              publicKey,
              message + " (modified)",
              signature
            );

            if (!valid || modifiedMessageValid) {
              throw new Error("Signature verification failed.");
            }

            signatureValue.textContent = signatureHex;
            verification.textContent = "Valid for this wallet address.";
            modifiedVerification.textContent = "Rejected, as expected.";
            signatureResult.hidden = false;
            passphraseInput.value = "";
            setStatus(signatureStatus, "Message signed and verified.", "success");
          } catch (error) {
            console.error("KeyChain could not sign or verify the message.", error);
            setStatus(
              signatureStatus,
              "Could not unlock the wallet or verify the signature. Check your passphrase and try again.",
              "error"
            );
          } finally {
            signButton.disabled = false;
          }
        });

        copyButton.addEventListener("click", function () {
          if (!wallet) {
            setStatus(copyStatus, "Wallet not found.", "error");
            return;
          }
          if (!global.navigator.clipboard) {
            setStatus(copyStatus, "Copying is not supported in this browser.", "error");
            return;
          }

          global.navigator.clipboard
            .writeText(wallet.addressHex)
            .then(function () {
              setStatus(copyStatus, "Address copied.", "success");
            })
            .catch(function (error) {
              console.error("KeyChain could not copy the wallet address.", error);
              setStatus(copyStatus, "KeyChain could not copy the address.", "error");
            });
        });
      }
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.walletViews = global.KeyChain.walletViews || {};
  global.KeyChain.walletViews.renderWalletView = renderWalletView;
})(window);

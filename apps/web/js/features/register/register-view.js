/*
 * Register view — page object.
 *
 * Two modes:
 *   /register                -> pick a wallet from the keystore, register it
 *   /register/:addressHex    -> register that specific wallet
 *
 * The view depends on:
 *   - chainService   (submit_tx, get_nonce)
 *   - keystoreService (keystore_list, keystore_sign)
 *
 * The view does NOT touch the chain state directly (decision §17) and does
 * NOT trust the sender field of anything it builds (the chain re-derives
 * the address; the view just supplies the keystore-recorded address).
 *
 * Flow:
 *   1. User picks wallet (or arrives with one in the URL)
 *   2. User enters a display name and confirms the public-visibility warning
 *   3. User enters passphrase
 *   4. Build tx with current nonce, sign the preimage, submit
 *   5. On success, navigate to /user/<addressHex>
 *   6. On failure, render a friendly message for the specific error code
 */
(function initRegisterView(global) {
  "use strict";

  const MAX_NAME_BYTES = 64;

  function renderRegisterView(deps, ctx) {
    const chainService = deps.chainService;
    const keystoreService = deps.keystoreService;

    // Collect wallets once at render time. If a wallet is specified in the
    // URL, use it; otherwise let the user pick.
    const wallets = keystoreService.keystore_list();
    const urlAddress = ctx && ctx.params && ctx.params.addressHex;

    let selectedAddress = urlAddress || (wallets.length > 0 ? wallets[0].addressHex : "");

    let formHtml;
    if (wallets.length === 0) {
      formHtml =
        '<p class="notice">' +
        'You do not have any wallets in this browser. ' +
        '<a href="#/wallet/create">Create a wallet</a> first, then come back to register.' +
        '</p>';
    } else if (urlAddress && !wallets.some(function (w) { return w.addressHex === urlAddress; })) {
      formHtml =
        '<p class="error">' +
        'The wallet <code>' + escapeHtml(urlAddress) + '</code> is not in this browser. ' +
        'Use a wallet you control, or <a href="#/register">pick a different wallet</a>.' +
        '</p>';
    } else {
      const walletOptions = wallets.map(function (w) {
        const selected = w.addressHex === selectedAddress ? " selected" : "";
        const label = w.label ? w.label + " — " + shortHex(w.addressHex) : shortHex(w.addressHex);
        return '<option value="' + escapeHtml(w.addressHex) + '"' + selected + '>' +
               escapeHtml(label) + '</option>';
      }).join("");

      formHtml = [
        '<form id="register-form">',
        '  <label>Wallet',
        '    <select id="reg-wallet"' + (urlAddress ? ' disabled' : '') + '>',
               walletOptions,
        '    </select>',
        '  </label>',
        '  <label>Display name',
        '    <input id="reg-name" type="text" autocomplete="off" maxlength="64" />',
        '    <small class="hint"><span id="reg-count">0</span> / ' + MAX_NAME_BYTES + ' bytes</small>',
        '  </label>',
        '  <div class="notice warning">',
        '    <strong>Display names are public.</strong> ' +
        'Do not put full legal names, national ID numbers, phone numbers, ' +
        'passwords, or private keys here. Anything you enter will be stored ' +
        'on-chain and visible to anyone who knows your address.',
        '  </div>',
        '  <label class="checkbox">',
        '    <input id="reg-confirm" type="checkbox" />',
        '    I understand this will be publicly visible.',
        '  </label>',
        '  <label>Passphrase',
        '    <input id="reg-pass" type="password" autocomplete="current-password" />',
        '  </label>',
        '  <button id="reg-submit" type="submit">Register display name</button>',
        '  <p id="reg-status" class="status" role="status" aria-live="polite"></p>',
        '</form>'
      ].join("\n");
    }

    return {
      title: "Register a display name — KeyChain",
      html:
        '<section class="page register-page">' +
        '  <h1 tabindex="-1">Register a display name</h1>' +
        '  <p class="muted">A display name links a human-readable label to your wallet address. ' +
        'Your address remains the canonical identifier.</p>' +
        formHtml +
        '</section>',
      onMount: function (root) {
        if (wallets.length === 0) return;
        if (urlAddress && !wallets.some(function (w) { return w.addressHex === urlAddress; })) return;

        const form = root.querySelector("#register-form");
        if (!form) return;

        const nameInput = root.querySelector("#reg-name");
        const countEl = root.querySelector("#reg-count");
        const confirmBox = root.querySelector("#reg-confirm");
        const passInput = root.querySelector("#reg-pass");
        const submitBtn = root.querySelector("#reg-submit");
        const status = root.querySelector("#reg-status");
        const walletSelect = root.querySelector("#reg-wallet");

        function updateCount() {
          const bytes = global.KeyChain.crypto_utf8_encode(nameInput.value);
          countEl.textContent = String(bytes.length);
          countEl.parentElement.classList.toggle("over", bytes.length > MAX_NAME_BYTES);
        }
        nameInput.addEventListener("input", updateCount);
        updateCount();

        form.addEventListener("submit", async function (e) {
          e.preventDefault();
          status.textContent = "";
          status.className = "status";

          const addressHex = walletSelect ? walletSelect.value : selectedAddress;
          const displayName = nameInput.value;
          const passphrase = passInput.value;

          // Local validation before we ask the chain.
          const nameBytes = global.KeyChain.crypto_utf8_encode(displayName);
          if (nameBytes.length === 0) {
            setStatus(status, "error", "Enter a display name.");
            return;
          }
          if (nameBytes.length > MAX_NAME_BYTES) {
            setStatus(status, "error",
              "Display name is " + nameBytes.length + " bytes; the maximum is " + MAX_NAME_BYTES + ".");
            return;
          }
          if (!confirmBox.checked) {
            setStatus(status, "error",
              "Please confirm you understand this name will be publicly visible.");
            return;
          }
          if (!passphrase) {
            setStatus(status, "error", "Enter your passphrase.");
            return;
          }

          submitBtn.disabled = true;
          setStatus(status, "pending", "Building and signing registration…");

          try {
            // 1. Read the current nonce for this address.
            const nonce = chainService.chain_get_nonce(addressHex);

            // 2. Build the tx (no signature yet).
            const txObj = global.KeyChain.transaction.build_user_register({
              sender: global.KeyChain.crypto_address_from_hex(addressHex),
              nonce: nonce,
              display_name: displayName
            });

            // 3. Encode the preimage (WITHOUT signature). Sign the bytes.
            const preimage = global.KeyChain.transaction.encode_tx(txObj);
            const sigHex = await keystoreService.keystore_sign(passphrase, addressHex, preimage);
            const signature = global.KeyChain.crypto_hex_to_bytes(sigHex);

            // 4. Append the signature to produce the full signed tx.
            const signedBytes = global.KeyChain.transaction.encode_tx_signed(txObj, signature);

            // 5. Submit.
            setStatus(status, "pending", "Submitting registration…");
            const result = await chainService.chain_submit_tx(signedBytes);

            if (!result.ok) {
              setStatus(status, "error", friendlyError(result.error));
              submitBtn.disabled = false;
              return;
            }

            // 6. Success: clear the passphrase field, then navigate.
            passInput.value = "";
            setStatus(status, "success", "Registered. Redirecting to your profile…");
            // Small delay so the message is visible before the router swaps the page.
            setTimeout(function () {
              global.location.hash = "#/user/" + addressHex;
            }, 400);
          } catch (err) {
            submitBtn.disabled = false;
            setStatus(status, "error", friendlyError(err.message || String(err)));
          }
        });
      }
    };
  }

  // Map chain-service error strings to user-facing messages. Unknown errors
  // are shown as-is so they are not silently swallowed.
  function friendlyError(raw) {
    if (!raw) return "Registration failed.";
    if (raw.indexOf("TX_PROFILE_ALREADY_REGISTERED") === 0) {
      return "This wallet has already registered a display name. " +
             "Profile updates are not available yet.";
    }
    if (raw.indexOf("TX_INVALID_NONCE") === 0) {
      return "The chain's view of this wallet has changed since this page loaded. " +
             "Refresh and try again.";
    }
    if (raw.indexOf("TX_BAD_SIGNATURE") === 0 || raw.indexOf("TX_VERIFY_FAILED") === 0) {
      return "The signature did not verify. This usually means the passphrase is wrong.";
    }
    if (raw.indexOf("TX_SENDER_MISMATCH") === 0) {
      return "The selected wallet's public key does not match its address. " +
             "The keystore record may be corrupted.";
    }
    if (raw.indexOf("TX_PUBLIC_KEY_UNAVAILABLE") === 0) {
      return "This wallet is not known to the chain's key resolver. " +
             "Try reloading the page.";
    }
    if (raw.indexOf("CHAIN_STATE_WRITE_FAILED") === 0) {
      return "The registration could not be saved. Your browser may be out of storage. " +
             "Nothing was changed.";
    }
    if (raw.indexOf("KEYSTORE_INVALID_PASSPHRASE") === 0) {
      return "Incorrect passphrase.";
    }
    return raw;
  }

  function setStatus(el, kind, text) {
    el.className = "status " + kind;
    el.textContent = text;
  }

  function shortHex(hex) {
    return hex.slice(0, 8) + "…" + hex.slice(-6);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.registerViews = global.KeyChain.registerViews || {};
  global.KeyChain.registerViews.renderRegisterView = renderRegisterView;
})(window);

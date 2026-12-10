/*
 * Send view — page object.
 *
 * Two modes:
 *   /send                -> pick a wallet, pick a recipient, enter amount
 *   /send/:addressHex    -> send from that specific wallet
 *
 * Depends on chainService (nonce, balance, submit) and keystoreService
 * (list, sign). Does NOT touch chain state directly.
 */
(function initSendView(global) {
  "use strict";

  function renderSendView(deps, ctx) {
    const chainService = deps.chainService;
    const keystoreService = deps.keystoreService;
    const navigate = (ctx && ctx.navigate) || function (p) { global.location.hash = p.charAt(0) === "#" ? p : "#" + p; };

    const wallets = keystoreService.keystore_list();
    const urlAddress = ctx && ctx.params && ctx.params.addressHex;
    const selectedAddress = urlAddress || (wallets.length > 0 ? wallets[0].addressHex : "");

    let formHtml;
    if (wallets.length === 0) {
      formHtml =
        '<p class="notice">' +
        'You do not have any wallets in this browser. ' +
        '<a href="#/wallet/create">Create a wallet</a> first.' +
        '</p>';
    } else if (urlAddress && !wallets.some(function (w) { return w.addressHex === urlAddress; })) {
      formHtml =
        '<p class="error">The wallet <code>' + escapeHtml(urlAddress) +
        '</code> is not in this browser.</p>';
    } else {
      const walletOptions = wallets.map(function (w) {
        const selected = w.addressHex === selectedAddress ? " selected" : "";
        const label = w.label ? w.label + " — " + shortHex(w.addressHex) : shortHex(w.addressHex);
        return '<option value="' + escapeHtml(w.addressHex) + '"' + selected + '>' +
               escapeHtml(label) + '</option>';
      }).join("");

      formHtml = [
        '<form id="send-form">',
        '  <label>From wallet',
        '    <select id="send-wallet"' + (urlAddress ? ' disabled' : '') + '>',
               walletOptions,
        '    </select>',
        '  </label>',
        '  <p class="muted">Balance: <strong id="send-balance">—</strong> units</p>',
        '  <label>Recipient address',
        '    <input id="send-recipient" type="text" autocomplete="off" spellcheck="false" placeholder="64 hex characters" />',
        '  </label>',
        '  <label>Amount (units)',
        '    <input id="send-amount" type="text" inputmode="numeric" autocomplete="off" placeholder="0" />',
        '  </label>',
        '  <div class="notice warning">',
        '    <strong>This is a mock chain.</strong> ' +
        'Transfers are irreversible here just as they will be on the real ' +
        'network. Confirm the recipient and amount before submitting. ' +
        'Amounts are in raw units — no denomination has been defined yet.',
        '  </div>',
        '  <label class="checkbox">',
        '    <input id="send-confirm" type="checkbox" />',
        '    I have checked the recipient and amount.',
        '  </label>',
        '  <label>Passphrase',
        '    <input id="send-pass" type="password" autocomplete="current-password" />',
        '  </label>',
        '  <button id="send-submit" type="submit">Send</button>',
        '  <p id="send-status" class="status" role="status" aria-live="polite"></p>',
        '</form>'
      ].join("\n");
    }

    return {
      title: "Send value — KeyChain",
      html:
        '<section class="page send-page">' +
        '  <h1 tabindex="-1">Send value</h1>' +
        '  <p class="muted">Transfer native units to another address.</p>' +
        formHtml +
        '</section>',
      onMount: function (root) {
        if (wallets.length === 0) return;
        if (urlAddress && !wallets.some(function (w) { return w.addressHex === urlAddress; })) return;

        const form = root.querySelector("#send-form");
        if (!form) return;

        const walletSelect = root.querySelector("#send-wallet");
        const balanceEl = root.querySelector("#send-balance");
        const recipientInput = root.querySelector("#send-recipient");
        const amountInput = root.querySelector("#send-amount");
        const confirmBox = root.querySelector("#send-confirm");
        const passInput = root.querySelector("#send-pass");
        const submitBtn = root.querySelector("#send-submit");
        const status = root.querySelector("#send-status");

        function currentAddress() {
          return walletSelect ? walletSelect.value : selectedAddress;
        }
        function refreshBalance() {
          const b = chainService.chain_get_balance(currentAddress());
          balanceEl.textContent = b.toString();
        }
        refreshBalance();
        if (walletSelect) walletSelect.addEventListener("change", refreshBalance);

        form.addEventListener("submit", async function (e) {
          e.preventDefault();
          setStatus(status, "", "");

          const addressHex = currentAddress();
          const recipientHex = recipientInput.value.trim().toLowerCase();
          const amountStr = amountInput.value.trim();
          const passphrase = passInput.value;

          // Local validation.
          if (!/^[0-9a-f]{64}$/.test(recipientHex)) {
            setStatus(status, "error", "Recipient must be 64 lowercase hex characters.");
            return;
          }
          if (!/^[0-9]+$/.test(amountStr)) {
            setStatus(status, "error", "Amount must be a non-negative integer in units.");
            return;
          }
          let amount;
          try { amount = BigInt(amountStr); }
          catch (err) { setStatus(status, "error", "Invalid amount."); return; }
          if (amount < 0n || amount > global.KeyChain.transaction.U128_MAX) {
            setStatus(status, "error", "Amount must fit in u128.");
            return;
          }
          if (!confirmBox.checked) {
            setStatus(status, "error", "Please confirm you have checked the recipient and amount.");
            return;
          }
          if (!passphrase) {
            setStatus(status, "error", "Enter your passphrase.");
            return;
          }

          submitBtn.disabled = true;
          setStatus(status, "pending", "Building and signing transfer…");

          try {
            const nonce = chainService.chain_get_nonce(addressHex);
            const txObj = global.KeyChain.transaction.build_transfer({
              sender: global.KeyChain.crypto_address_from_hex(addressHex),
              recipient: global.KeyChain.crypto_address_from_hex(recipientHex),
              nonce: nonce,
              value: amount
            });
            const preimage = global.KeyChain.transaction.encode_tx(txObj);
            const sigHex = await keystoreService.keystore_sign(passphrase, addressHex, preimage);
            const signature = global.KeyChain.crypto_hex_to_bytes(sigHex);
            const signedBytes = global.KeyChain.transaction.encode_tx_signed(txObj, signature);

            setStatus(status, "pending", "Submitting transfer…");
            const result = await chainService.chain_submit_tx(signedBytes);

            if (!result.ok) {
              // Validation failure: nothing was accepted, no nonce bump.
              setStatus(status, "error", friendlyError(result.error));
              submitBtn.disabled = false;
              return;
            }

            // Execution may still have failed (insufficient balance). That
            // is a receipt with status "failed". The submission is not an
            // error, but the user needs to see it did not go through.
            if (result.receipt.status !== "success") {
              setStatus(status, "error",
                "Transfer failed: " + friendlyError(result.receipt.error) +
                " (nonce was consumed; refresh to see the current balance.)");
              submitBtn.disabled = false;
              refreshBalance();
              return;
            }

            passInput.value = "";
            setStatus(status, "success", "Transfer submitted.");
            setTimeout(function () { navigate("/user/" + addressHex); }, 400);
          } catch (err) {
            submitBtn.disabled = false;
            setStatus(status, "error", friendlyError(err.message || String(err)));
          }
        });
      }
    };
  }

  function friendlyError(raw) {
    if (!raw) return "Something went wrong.";
    if (raw.indexOf("STATE_INSUFFICIENT_BALANCE") === 0) {
      return "Insufficient balance.";
    }
    if (raw.indexOf("STATE_BALANCE_OVERFLOW") === 0) {
      return "The recipient's balance would overflow.";
    }
    if (raw.indexOf("TX_INVALID_NONCE") === 0) {
      return "The chain's view of this wallet changed since the page loaded. Refresh and try again.";
    }
    if (raw.indexOf("TX_BAD_SIGNATURE") === 0 || raw.indexOf("TX_VERIFY_FAILED") === 0) {
      return "The signature did not verify. This usually means the passphrase is wrong.";
    }
    if (raw.indexOf("TX_SENDER_MISMATCH") === 0) {
      return "The selected wallet's public key does not match its address.";
    }
    if (raw.indexOf("TX_INVALID_RECIPIENT") === 0) {
      return "Recipient address is malformed.";
    }
    if (raw.indexOf("TX_INVALID_AMOUNT") === 0) {
      return "Amount is invalid.";
    }
    if (raw.indexOf("KEYSTORE_INVALID_PASSPHRASE") === 0) {
      return "Incorrect passphrase.";
    }
    return raw;
  }

  function setStatus(el, kind, text) {
    el.className = "status " + (kind || "");
    el.textContent = text;
  }
  function shortHex(hex) { return hex.slice(0, 8) + "…" + hex.slice(-6); }
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.sendViews = global.KeyChain.sendViews || {};
  global.KeyChain.sendViews.renderSendView = renderSendView;
})(window);

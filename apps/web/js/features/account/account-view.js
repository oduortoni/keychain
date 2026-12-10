(function initAccountView(global) {
  "use strict";

  function setStatus(element, message, kind) {
    element.textContent = message;
    element.className = "status" + (kind ? " " + kind : "");
  }

  function renderAccountView(accountService, accountId) {
    return {
      title: "Account — KeyChain",
      html: `
        <header class="page-header">
          <p class="breadcrumb"><a href="#/account">Accounts</a> / Account</p>
          <h1 tabindex="-1">Your account</h1>
          <p class="lede">This is your KeyChain account address.</p>
        </header>
        <section class="card">
          <h2>Account address</h2>
          <p id="account-address" class="account-address mono"></p>
          <p><a class="profile-link" href="#/user/${encodeURIComponent(accountId)}">Public profile</a></p>
          <button id="copy-address" class="secondary-button" type="button">
            Copy address
          </button>
          <p id="copy-status" class="status" role="status" aria-live="polite"></p>
        </section>
        <section class="card">
          <h2>Account details</h2>
          <dl class="detail-list">
            <dt>Status</dt>
            <dd id="account-status">Loading…</dd>
            <dt>Created</dt>
            <dd id="account-created">Loading…</dd>
          </dl>
        </section>`,
      onMount: function (root) {
        const addressElement = root.querySelector("#account-address");
        const statusElement = root.querySelector("#account-status");
        const createdElement = root.querySelector("#account-created");
        const copyButton = root.querySelector("#copy-address");
        const copyStatus = root.querySelector("#copy-status");

        accountService
          .get(accountId)
          .then(function (account) {
            if (!root.contains(statusElement)) return;
            addressElement.textContent = account.address;
            statusElement.textContent = account.status;
            createdElement.textContent = new Date(
              account.createdAt
            ).toLocaleString();
          })
          .catch(function (error) {
            if (!root.contains(statusElement)) return;
            addressElement.textContent = "Unavailable.";

            if (error && error.message === "Account not found.") {
              statusElement.textContent = "Account not found.";
              return;
            }

            console.error("KeyChain could not load this account.", error);
            statusElement.textContent = "KeyChain could not load this account.";
          });

        copyButton.addEventListener("click", function () {
          const address = addressElement.textContent;

          if (!global.navigator.clipboard) {
            setStatus(copyStatus, "Copying is not supported in this browser.", "error");
            return;
          }

          global.navigator.clipboard
            .writeText(address)
            .then(function () {
              setStatus(copyStatus, "Address copied.", "success");
            })
            .catch(function (error) {
              console.error("KeyChain could not copy the address.", error);
              setStatus(copyStatus, "KeyChain could not copy the address.", "error");
            });
        });
      }
    };
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.accountViews = global.KeyChain.accountViews || {};
  global.KeyChain.accountViews.renderAccountView = renderAccountView;
})(window);

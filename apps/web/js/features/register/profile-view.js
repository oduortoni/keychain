/*
 * Public profile view — page object.
 *
 * Depends ONLY on chainService (decision §14). No keystore, no passphrase,
 * no wallet. This is the public-facing half of registration: anyone who
 * knows an address can read its display name.
 *
 * Also renders inline "Recent activity" (decision §6): up to 5 entries,
 * most-recent-first, using the same ordering rule the chain state stores.
 * This is where the checkpoint's "registration appears in the user's
 * activity history" is satisfied.
 */
(function initProfileView(global) {
  "use strict";

  const MAX_ACTIVITY_DISPLAYED = 5;

  function renderProfileView(deps, ctx) {
    const chainService = deps.chainService;
    const addressHex = ctx && ctx.params && ctx.params.addressHex;

    if (!addressHex || !/^[0-9a-fA-F]{64}$/.test(addressHex)) {
      return {
        title: "Profile — KeyChain",
        html:
          '<section class="page profile-page">' +
          '  <h1 tabindex="-1">Profile</h1>' +
          '  <p class="error">Invalid address. Expected 64 hexadecimal characters.</p>' +
          '</section>',
        onMount: function () {}
      };
    }

    const normalized = addressHex.toLowerCase();
    const user = chainService.chain_get_user(normalized);
    const activity = chainService.chain_get_activity({ involves: normalized });
    const recent = activity.slice(0, MAX_ACTIVITY_DISPLAYED);

    const heading = user ? user.display_name : "Unregistered address";
    const titleLine = user ? heading + " — KeyChain" : "Profile — KeyChain";

    let bodyHtml;
    if (user) {
      bodyHtml = [
        '<dl class="profile-fields">',
        '  <dt>Display name</dt>',
        '  <dd>' + escapeHtml(user.display_name) + '</dd>',
        '  <dt>Address</dt>',
        '  <dd><code class="address">' + escapeHtml(normalized) + '</code></dd>',
        '  <dt>Registered</dt>',
        '  <dd>' + escapeHtml(formatTime(user.registered_at)) + '</dd>',
        '  <dt>Registration transaction</dt>',
        '  <dd><code class="tx-hash">' + escapeHtml(user.registered_tx_hash) + '</code></dd>',
        '  <dt>Balance</dt>',
        '  <dd><strong>' + escapeHtml(chainService.chain_get_balance(normalized).toString()) + '</strong> units</dd>',
        '</dl>'
      ].join("\n");
    } else {
      bodyHtml = [
        '<p class="muted">This address has not registered a display name.</p>',
        '<dl class="profile-fields">',
        '  <dt>Address</dt>',
        '  <dd><code class="address">' + escapeHtml(normalized) + '</code></dd>',
        '  <dt>Balance</dt>',
        '  <dd><strong>' + escapeHtml(chainService.chain_get_balance(normalized).toString()) + '</strong> units</dd>',
        '</dl>',
        '<p><a class="profile-link" href="#/register/' +
          encodeURIComponent(normalized) + '">Register this address</a></p>'
      ].join("\n");
    }

    let activityHtml = "";
    if (recent.length > 0) {
      const rows = recent.map(function (entry) {
        const statusClass = entry.status === "success" ? "status-ok" : "status-failed";
        let detail = escapeHtml(entry.kind);
        if (entry.kind === "transfer") {
          const isSender = entry.sender_hex === normalized;
          if (isSender && entry.recipient_hex === normalized) {
            detail = "self-transfer";
          } else if (isSender) {
            detail = "sent to " + shortHex(entry.recipient_hex || "");
          } else {
            detail = "received from " + shortHex(entry.sender_hex);
          }
        }
        return '<li class="activity-entry ' + statusClass + '">' +
          '<span class="activity-kind">' + escapeHtml(detail) + '</span> ' +
          '<span class="activity-status">' + escapeHtml(entry.status || "") + '</span> ' +
          '<span class="activity-time">' + escapeHtml(formatTime(entry.at)) + '</span> ' +
          '<code class="tx-hash">' + escapeHtml(entry.tx_hash_hex) + '</code>' +
          '</li>';
      }).join("\n");
      activityHtml =
        '<section class="profile-activity">' +
        '<h2>Recent activity</h2>' +
        '<ul class="activity-list">' + rows + '</ul>' +
        '</section>';
    }

    function shortHex(hex) {
      if (typeof hex !== "string" || hex.length < 20) return hex || "";
      return hex.slice(0, 8) + "…" + hex.slice(-6);
    }
    
    return {
      title: titleLine,
      html:
        '<section class="page profile-page">' +
        '  <h1 tabindex="-1">' + escapeHtml(heading) + '</h1>' +
        bodyHtml +
        activityHtml +
        '</section>',
      onMount: function () {}
    };
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return iso;
      return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
    } catch (e) {
      return iso;
    }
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
  global.KeyChain.registerViews.renderProfileView = renderProfileView;
})(window);

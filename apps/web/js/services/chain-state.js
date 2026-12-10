/*
 * KeyChain chain-state — single-snapshot persistence.
 *
 * - One localStorage key holding accounts, nonces, transactions,
 * receipts, and activity together. One write, one visible state. The
 * localStorage limitation for multi-tab concurrency is documented in the
 * file header and in README.md; we listen for the storage event to reload
 * the in-memory mirror, but we do not attempt to reconcile concurrent
 * writers.
 *
 * - Transactions, receipts, and chain state are separate
 * concepts. They live in separate fields of the same snapshot so that a
 * single atomic write persists a consistent view of all of them.
 *
 * - (activity caps, tiebreak): activity entries are stored in
 * the snapshot with an explicit `at` (ISO-8601 string) and are ordered
 * for query by `at` DESC, then `tx_hash_hex` ASC — a deterministic
 * secondary key that makes ordering independent of insertion order.
 *
 * Pure functions where possible: chain_state_apply_tx takes a snapshot
 * and a tx/receipt, returns a NEW snapshot. The caller decides whether to
 * save. This is what makes atomicity testable: a throwing save leaves the
 * previous snapshot in place.
 */
(function initChainState(global) {
  "use strict";

  const STORAGE_KEY = "keychain.slice2.chain";
  const STATE_VERSION = 1;
  const MAX_ACTIVITY = 100;

  function createChainState(storage, options) {
    if (!storage) throw new Error("Chain state storage is unavailable.");
    options = options || {};
    const key = options.storageKey || STORAGE_KEY;
    const maxActivity = options.maxActivity || MAX_ACTIVITY;

    // In-memory mirror of the last successfully read/written snapshot.
    // Never used as the source of truth; always re-read on load.
    let mirror = null;

    function emptySnapshot(chainIdHex) {
      return {
        state_version: STATE_VERSION,
        chain_id_hex: chainIdHex || "",
        accounts: {},
        nonces: {},
        transactions: {},
        receipts: {},
        activity: []
      };
    }

    function normalize(raw) {
      // Repair missing fields with defaults. Do not silently accept an
      // unknown state_version: that is a migration, which we have not
      // written and should not guess at.
      if (!raw || typeof raw !== "object") throw new Error("CHAIN_STATE_MALFORMED");
      if (raw.state_version !== STATE_VERSION) {
        throw new Error(
          "CHAIN_STATE_UNKNOWN_VERSION: found " + raw.state_version +
          ", this build understands " + STATE_VERSION
        );
      }
      const out = emptySnapshot(raw.chain_id_hex);
      out.accounts = raw.accounts || {};
      out.nonces = raw.nonces || {};
      out.transactions = raw.transactions || {};
      out.receipts = raw.receipts || {};
      out.activity = Array.isArray(raw.activity) ? raw.activity.slice() : [];
      return out;
    }

    function chain_state_load() {
      const rawStr = storage.getItem(key);
      if (!rawStr) {
        mirror = emptySnapshot(options.chainIdHex || "");
        return mirror;
      }
      let parsed;
      try {
        parsed = JSON.parse(rawStr);
      } catch (e) {
        throw new Error("CHAIN_STATE_MALFORMED: JSON parse failed");
      }
      mirror = normalize(parsed);
      return mirror;
    }

    function chain_state_save(snapshot) {
      // Validate before writing: never persist a snapshot that lacks a
      // known state_version or the required object fields.
      const normalized = normalize(snapshot);
      // Cap activity before writing, at the storage layer, so that the
      // persisted snapshot is already trimmed. The query layer applies
      // its own display cap (5) on top.
      if (normalized.activity.length > maxActivity) {
        normalized.activity = orderAndTrim(normalized.activity, maxActivity);
      } else {
        normalized.activity = orderAndTrim(normalized.activity, maxActivity);
      }
      storage.setItem(key, JSON.stringify(normalized));
      mirror = normalized;
    }

    // Order: `at` DESC, then tx_hash_hex ASC. Trim to maxEntries.
    function orderAndTrim(activity, maxEntries) {
      const sorted = activity.slice().sort(compareActivityDesc);
      if (sorted.length > maxEntries) sorted.length = maxEntries;
      return sorted;
    }

    // Exportable so chain-service can sort its query results with the
    // same rule. Keep the comparator in one place.
    function compareActivityDesc(a, b) {
      if (a.at !== b.at) return a.at < b.at ? 1 : -1; // later `at` first
      if (a.tx_hash_hex === b.tx_hash_hex) return 0;
      return a.tx_hash_hex < b.tx_hash_hex ? -1 : 1;   // ascending on tie
    }

    // Pure: takes a snapshot, returns the next snapshot with the tx applied.
    // The caller is responsible for persisting via chain_state_save.
    function chain_state_apply_tx(snapshot, tx, receipt, txHashHex) {
      const next = normalize(snapshot);

      // Append the transaction record.
      next.transactions[txHashHex] = {
        bytes_hex: receipt.signed_bytes_hex || "",
        sender_hex: receipt.sender_hex,
        type: tx.type,
        nonce: tx.nonce,
        at: receipt.at
      };

      // Append the receipt.
      next.receipts[txHashHex] = {
        status: receipt.status,
        gas_used: receipt.gas_used,
        error: receipt.error || null,
        at: receipt.at
      };

      // Per-type effects. Only user.register is known in Slice 2.
      if (tx.type === global.KeyChain.transaction.TX_TYPE_USER_REGISTER) {
        const payload = global.KeyChain.transaction.decode_payload(tx);
        const senderHex = receipt.sender_hex;
        next.accounts[senderHex] = {
          addressHex: senderHex,
          display_name: payload.display_name,
          registered_at: receipt.at,
          registered_tx_hash: txHashHex
        };
      }

      // Bump nonce only after successful execution. Caller has already
      // decided that a failure receipt was written (not applicable in
      // Slice 2 — only success receipts are persisted; see chain-service).
      next.nonces[receipt.sender_hex] = (next.nonces[receipt.sender_hex] || 0) + 1;

      // Append to activity, then re-order and trim.
      next.activity.push({
        tx_hash_hex: txHashHex,
        sender_hex: receipt.sender_hex,
        kind: kindFor(tx.type),
        at: receipt.at
      });
      next.activity = orderAndTrim(next.activity, maxActivity);

      return next;
    }

    function kindFor(type) {
      if (type === global.KeyChain.transaction.TX_TYPE_USER_REGISTER) return "user.register";
      return "unknown";
    }

    // Reload the mirror when another tab writes. We do NOT attempt to
    // merge: the doc says multi-tab concurrency is unsupported. We just
    // discard the stale mirror so the next load re-reads storage.
    if (typeof global.addEventListener === "function") {
      global.addEventListener("storage", function (e) {
        if (e && e.key === key) mirror = null;
      });
    }

    return Object.freeze({
      STORAGE_KEY: key,
      STATE_VERSION,
      MAX_ACTIVITY: maxActivity,
      chain_state_load,
      chain_state_save,
      chain_state_apply_tx,
      compare_activity_desc: compareActivityDesc,
      order_and_trim: orderAndTrim,
      empty_snapshot: emptySnapshot
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createChainState = createChainState;
})(window);

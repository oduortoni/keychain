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
  const STATE_VERSION = 2;
  const PREV_STATE_VERSION = 1;
  const MAX_ACTIVITY = 100;

  function createChainState(storage, options) {
    if (!storage) throw new Error("Chain state storage is unavailable.");
    options = options || {};
    const key = options.storageKey || STORAGE_KEY;
    const maxActivity = options.maxActivity || MAX_ACTIVITY;

    const genesisAllocations = options.genesisAllocations || [];   // [{ addressHex, amount }]
    const faucetEnabled = !!options.enableDevFaucet;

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
        balances: {},
        activity: [],
        faucet_allocations: []
      };
    }

    function normalize(raw) {
      if (!raw || typeof raw !== "object") throw new Error("CHAIN_STATE_MALFORMED");
      // v1 -> v2 migration: fill in the new fields, and default each
      // activity entry's status to "success" (all previous version activity was
      // successful by construction).
      if (raw.state_version === PREV_STATE_VERSION) {
        raw = migrate_v1_to_v2(raw);
      }
      if (raw.state_version !== STATE_VERSION) {
        throw new Error(
          "CHAIN_STATE_UNKNOWN_VERSION: found " + raw.state_version +
          ", this build understands " + STATE_VERSION
        );
      }
      const out = emptySnapshot(raw.chain_id_hex);
      out.accounts = raw.accounts || {};
      out.nonces = raw.nonces || {};
      out.balances = raw.balances || {};
      out.transactions = raw.transactions || {};
      out.receipts = raw.receipts || {};
      out.activity = Array.isArray(raw.activity) ? raw.activity.slice() : [];
      out.faucet_allocations = Array.isArray(raw.faucet_allocations) ? raw.faucet_allocations.slice() : [];
      return out;
    }

    function migrate_v1_to_v2(raw) {
      const out = Object.assign({}, raw);
      out.state_version = STATE_VERSION;
      out.balances = {};
      out.faucet_allocations = [];
      out.activity = (raw.activity || []).map(function (e) {
        const copy = Object.assign({}, e);
        if (!copy.status) copy.status = "success";
        return copy;
      });
      return out;
    }

    function chain_state_load() {
      const rawStr = storage.getItem(key);
      if (!rawStr) {
        const snap = emptySnapshot(options.chainIdHex || "");
        // Apply genesis allocations exactly once, on first creation.
        for (const a of genesisAllocations) {
          applyAllocation(snap, a, "genesis");
        }
        mirror = snap;
        // Persist immediately so the genesis is durable and a second
        // load does not re-apply it.
        chain_state_save(snap);
        return mirror;
      }
      let parsed;
      try {
        parsed = JSON.parse(rawStr);
      } catch (e) {
        throw new Error("CHAIN_STATE_MALFORMED: JSON parse failed");
      }
      const normalized = normalize(parsed);
      // If a v1 snapshot was migrated, persist the v2 form now so the
      // migration runs exactly once.
      if (parsed.state_version !== STATE_VERSION) {
        chain_state_save(normalized);
      }
      mirror = normalized;
      return mirror;
    }

    function applyAllocation(snapshot, allocation, source) {
      if (!allocation || typeof allocation.addressHex !== "string") {
        throw new Error("CHAIN_STATE_MALFORMED: allocation missing addressHex");
      }
      const amount = typeof allocation.amount === "bigint"
        ? allocation.amount
        : BigInt(allocation.amount);
      if (amount < 0n) throw new Error("CHAIN_STATE_MALFORMED: negative allocation");
      const prev = snapshot.balances[allocation.addressHex]
        ? BigInt(snapshot.balances[allocation.addressHex])
        : 0n;
      const next = prev + amount;
      if (next > global.KeyChain.transaction.U128_MAX) {
        throw new Error("STATE_BALANCE_OVERFLOW: allocation would overflow");
      }
      snapshot.balances[allocation.addressHex] = next.toString();
      if (source === "genesis") {
        snapshot.faucet_allocations.push({
          addressHex: allocation.addressHex,
          amount: amount.toString(),
          source: "genesis",
          at: new Date().toISOString()
        });
      }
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

    function chain_dev_faucet(addressHex, amount) {
      if (!faucetEnabled) throw new Error("CHAIN_DEV_FAUCET_DISABLED");
      const snap = chain_state_load();
      applyAllocation(snap, { addressHex: addressHex, amount: amount }, "faucet");
      snap.faucet_allocations.push({
        addressHex: addressHex,
        amount: (typeof amount === "bigint" ? amount : BigInt(amount)).toString(),
        source: "faucet",
        at: new Date().toISOString()
      });
      chain_state_save(snap);
      return snap.balances[addressHex];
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

      next.transactions[txHashHex] = {
        bytes_hex: receipt.signed_bytes_hex || "",
        sender_hex: receipt.sender_hex,
        type: tx.type,
        nonce: tx.nonce,
        at: receipt.at
      };

      next.receipts[txHashHex] = {
        status: receipt.status,
        gas_used: receipt.gas_used,
        error: receipt.error || null,
        at: receipt.at,
        events: Array.isArray(receipt.events) ? receipt.events.slice() : []
      };

      // Per-type effects.
      if (tx.type === global.KeyChain.transaction.TX_TYPE_USER_REGISTER) {
        if (receipt.status === "success") {
          const payload = global.KeyChain.transaction.decode_payload(tx);
          const senderHex = receipt.sender_hex;
          next.accounts[senderHex] = {
            addressHex: senderHex,
            display_name: payload.display_name,
            registered_at: receipt.at,
            registered_tx_hash: txHashHex
          };
        }
      } else if (tx.type === global.KeyChain.transaction.TX_TYPE_TRANSFER) {
        if (receipt.status === "success") {
          const senderHex = receipt.sender_hex;
          const recipientHex = receipt.transfer_recipient_hex;
          const amountBig = BigInt(receipt.transfer_amount);
          if (senderHex !== recipientHex) {
            const senderBal = next.balances[senderHex] ? BigInt(next.balances[senderHex]) : 0n;
            const recipBal = next.balances[recipientHex] ? BigInt(next.balances[recipientHex]) : 0n;
            next.balances[senderHex] = (senderBal - amountBig).toString();
            next.balances[recipientHex] = (recipBal + amountBig).toString();
          }
        }
        // On failure, balances are unchanged. See the chain-service
        // execution path: failed transfers are accepted (nonce moves,
        // receipt written), but value never leaves the sender.
      }

      // Nonce bump: always, because an accepted transaction consumes a
      // nonce regardless of execution outcome. Validation failures never
      // reach this function.
      next.nonces[receipt.sender_hex] = (next.nonces[receipt.sender_hex] || 0) + 1;

      // Activity entry — A1: every entry carries a status.
      const entry = {
        tx_hash_hex: txHashHex,
        sender_hex: receipt.sender_hex,
        kind: kindFor(tx.type),
        status: receipt.status,
        at: receipt.at
      };
      // For transfers, record the counterparty so `involves` filtering
      // can find this entry from the receiver's perspective.
      if (tx.type === global.KeyChain.transaction.TX_TYPE_TRANSFER) {
        entry.recipient_hex = receipt.transfer_recipient_hex;
      }
      next.activity.push(entry);
      next.activity = orderAndTrim(next.activity, maxActivity);

      return next;
    }

    function chain_state_get_balance(snapshot, addressHex) {
      const v = snapshot.balances[addressHex];
      return v === undefined ? 0n : BigInt(v);
    }

    function kindFor(type) {
      if (type === global.KeyChain.transaction.TX_TYPE_USER_REGISTER) return "user.register";
      if (type === global.KeyChain.transaction.TX_TYPE_TRANSFER) return "transfer";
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
      chain_state_get_balance,
      chain_dev_faucet,
      compare_activity_desc: compareActivityDesc,
      order_and_trim: orderAndTrim,
      empty_snapshot: emptySnapshot
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createChainState = createChainState;
})(window);

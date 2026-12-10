/*
 * KeyChain local chain service — the architectural boundary
 *
 * The register feature and profile view talk only to this contract. A future
 * RPC-based implementation of the same interface requires no change to the
 * feature, the profile view, or the tests.
 *
 * Contract:
 *   chain_id_hex()                     -> string
 *   protocol_version()                 -> number
 *   chain_tx_encode(tx)                -> Uint8Array
 *   chain_tx_decode(bytes)             -> { tx, signature }
 *   chain_tx_hash(signedBytes)         -> Uint8Array(32)
 *   chain_tx_validate(signedBytes)     -> { ok, tx, hash_hex, error? }
 *   chain_tx_execute(signedBytes)      -> { ok, tx_hash_hex, receipt, error? }
 *   chain_submit_tx(signedBytes)       -> { ok, tx_hash_hex?, receipt?, error? }
 *   chain_get_user(addressHex)         -> record | null
 *   chain_get_receipt(tx_hash_hex)     -> receipt | null
 *   chain_get_activity({ sender })     -> entries, most-recent-first
 *   chain_get_nonce(addressHex)        -> number
 *
 * The local implementation is single-node, in-browser, localStorage-backed.
 * It is a simulation; it is not a decentralised network and does not
 * claim to be (documented in README.md and in the service header).
 */
(function initChainService(global) {
  "use strict";

  function createLocalChainService(chainState, cryptoService, options) {
    if (!chainState) throw new Error("A chain state is required.");
    if (!cryptoService) throw new Error("A crypto service is required.");
    options = options || {};
    const resolvePublicKey = options.resolvePublicKey;
    if (typeof resolvePublicKey !== "function") {
      throw new Error("A resolvePublicKey function is required.");
    }
    const configuredChainIdHex = options.chainIdHex;
    const configuredProtocolVersion = options.protocolVersion;
    const now = options.now || function () { return new Date().toISOString(); };

    const tx = global.KeyChain.transaction;
    const enc = global.KeyChain.encoding;
    const tf = global.KeyChain.transfer;
    if(!tf) throw new Error("transfer.js must load before chain-service.js");
    const toHex = global.KeyChain.crypto_bytes_to_hex;
    const fromHex = global.KeyChain.crypto_hex_to_bytes;

    if (!tx || !enc) throw new Error("transaction.js and encoding.js must load first");

    // Assert the chain state was created for this chain. A mismatch means
    // a misconfiguration (different chain ID than the persisted snapshot).
    (function assertChainId() {
      const snap = chainState.chain_state_load();
      if (!snap.chain_id_hex) {
        // First load: stamp the snapshot with the configured chain ID
        // without otherwise modifying it.
        const stamped = Object.assign({}, snap, { chain_id_hex: configuredChainIdHex });
        chainState.chain_state_save(stamped);
        return;
      }
      if (snap.chain_id_hex !== configuredChainIdHex) {
        throw new Error(
          "CHAIN_STATE_CHAIN_ID_MISMATCH: snapshot has " + snap.chain_id_hex +
          ", service configured for " + configuredChainIdHex
        );
      }
    })();

    // ---- Read-only queries ----

    function chain_id_hex() { return tx.chain_id_hex(); }
    function protocol_version() { return tx.PROTOCOL_VERSION; }

    function chain_get_nonce(addressHex) {
      const snap = chainState.chain_state_load();
      return snap.nonces[addressHex] || 0;
    }

    function chain_get_balance(addressHex) {
      const snap = chainState.chain_state_load();
      return chainState.chain_state_get_balance(snap, addressHex);
    }

    function chain_dev_faucet(addressHex, amount) {
      if (options.enableDevFaucet !== true) {
        return { ok: false, error: "CHAIN_DEV_FAUCET_DISABLED" };
      }
      try {
        const balance = chainState.chain_dev_faucet(addressHex, amount);
        return { ok: true, balance: balance };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }

    function chain_get_user(addressHex) {
      const snap = chainState.chain_state_load();
      const rec = snap.accounts[addressHex];
      return rec ? Object.freeze(Object.assign({}, rec)) : null;
    }

    function chain_get_receipt(tx_hash_hex) {
      const snap = chainState.chain_state_load();
      const rec = snap.receipts[tx_hash_hex];
      return rec ? Object.freeze(Object.assign({}, rec)) : null;
    }

    function chain_get_activity(filter) {
      filter = filter || {};
      const snap = chainState.chain_state_load();
      let entries = snap.activity.slice();
      if (typeof filter.involves === "string") {
        const a = filter.involves;
        entries = entries.filter(function (e) {
          return e.sender_hex === a || e.recipient_hex === a;
        });
      }
      entries.sort(chainState.compare_activity_desc);
      return entries;
    }

    // ---- Encoders (thin re-exports for the feature's convenience) ----

    function chain_tx_encode(txObj) { return tx.encode_tx(txObj); }
    function chain_tx_decode(bytes) { return tx.decode_tx(bytes); }
    function chain_tx_hash(signedBytes) { return tx.tx_hash(signedBytes); }

    // ---- Validation ----
    //
    // Rejects before execution, returns { ok, error }. On success returns
    // the decoded tx, the signature bytes, the preimage bytes, and the
    // hash_hex. The tx_hash is computed from the SIGNED form per §10.
    async function chain_tx_validate(signedBytes) {
      if (!(signedBytes instanceof Uint8Array)) {
        return { ok: false, error: "TX_MALFORMED: input must be Uint8Array" };
      }

      let decoded;
      try {
        decoded = chain_tx_decode(signedBytes);
      } catch (e) {
        return { ok: false, error: e.message };
      }
      const { tx: txObj, signature } = decoded;
      if (!signature) {
        return { ok: false, error: "TX_UNSIGNED: submission requires a signature" };
      }

      // Chain ID.
      if (toHex(txObj.chain_id) !== configuredChainIdHex) {
        return { ok: false, error: "TX_WRONG_CHAIN" };
      }
      // Protocol version.
      if (txObj.protocol_version !== configuredProtocolVersion) {
        return {
          ok: false,
          error: "TX_UNSUPPORTED_PROTOCOL_VERSION: got " + txObj.protocol_version
        };
      }
      const senderHex = toHex(txObj.sender);
      // Type.
      let transferAmount = null;
      if (txObj.type === tx.TX_TYPE_USER_REGISTER) {
        const existing = chain_get_user(senderHex);
        if (existing) {
          return {
            ok: false,
            error: "TX_PROFILE_ALREADY_REGISTERED: this wallet has already registered a display name"
          };
        }
      }

            // Payload schema for transfer.
      let payload;
      try {
        payload = tx.decode_payload(txObj);
      } catch (e) {
        return { ok: false, error: e.message };
      }

      // For transfers, validate the value is nonzero-legal (zero allowed
      // per confirmed decision) and within u128 (already enforced by the
      // encoder, but re-check for defence in depth).
      if (txObj.type === tx.TX_TYPE_TRANSFER) {
        if (typeof txObj.value === "bigint") {
          transferAmount = txObj.value;
        } else if (
          typeof txObj.value === "number" &&
          Number.isSafeInteger(txObj.value) &&
          txObj.value >= 0
        ) {
          transferAmount = BigInt(txObj.value);
        } else {
          return { ok: false, error: "TX_INVALID_AMOUNT" };
        }
        if (transferAmount > tx.U128_MAX) {
          return { ok: false, error: "TX_INVALID_AMOUNT" };
        }
      }

      // Nonce.
      const expectedNonce = chain_get_nonce(senderHex);
      if (txObj.nonce !== expectedNonce) {
        return {
          ok: false,
          error: "TX_INVALID_NONCE: got " + txObj.nonce + ", expected " + expectedNonce
        };
      }

      // Public key lookup. The chain does not trust the sender field; it
      // re-derives the address from the public key (decision §9).
      let publicKey;
      try {
        publicKey = resolvePublicKey(senderHex);
      } catch (e) {
        return { ok: false, error: "TX_PUBLIC_KEY_UNAVAILABLE" };
      }
      if (!publicKey) return { ok: false, error: "TX_PUBLIC_KEY_UNAVAILABLE" };
      if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) {
        return { ok: false, error: "TX_PUBLIC_KEY_MALFORMED" };
      }

      // The sender must be the address derived from the public key.
      const derivedAddrBytes = cryptoService.crypto_address_from_public(publicKey);
      if (toHex(derivedAddrBytes) !== senderHex) {
        return { ok: false, error: "TX_SENDER_MISMATCH: sender is not the address of the signing key" };
      }

      // Preimage reconstruction: re-encode WITHOUT the signature. This is
      // derived from the decoded tx, not from the caller's bytes, so a
      // crafted signedBytes cannot smuggle a different preimage.
      const preimage = chain_tx_encode(txObj);

      // Signature verification.
      let sigValid;
      try {
        sigValid = await cryptoService.crypto_verify(publicKey, preimage, signature);
      } catch (e) {
        return { ok: false, error: "TX_VERIFY_FAILED: " + e.message };
      }
      if (!sigValid) return { ok: false, error: "TX_BAD_SIGNATURE" };

      // Duplicate hash check (a second line of defence against replay;
      // the nonce check already catches the ordinary case).
      const hashHex = toHex(tx.tx_hash(signedBytes));
      if (chain_get_receipt(hashHex)) {
        return { ok: false, error: "TX_ALREADY_KNOWN" };
      }

      return {
        ok: true,
        tx: txObj,
        signature,
        preimage,
        payload,
        sender_hex: senderHex,
        hash_hex: hashHex,
        value: transferAmount
      };
    }

    // ---- Execution ----
    //
    // Callers should use chain_submit_tx. chain_tx_execute is exposed for
    // tests and for a future RPC implementation that wants to separate
    // validation and execution.
    async function chain_tx_execute(signedBytes) {
      const v = await chain_tx_validate(signedBytes);
      if (!v.ok) return v;

      // Determine status. A transfer with insufficient balance is ACCEPTED
      // by validation (signature and nonce are valid) but FAILS during
      // execution: the receipt records the failure, balances do not move,
      // the nonce still bumps.
      let status = "success";
      let error = null;
      let transfer_recipient_hex = null;
      let transfer_amount = null;
      let events = [];

      if (v.tx.type === tx.TX_TYPE_TRANSFER) {
        const senderBal = chain_get_balance(v.sender_hex);
        const amount = v.value;
        if (senderBal < amount) {
          status = "failed";
          error = "STATE_INSUFFICIENT_BALANCE";
        } else {
          const recipient = v.payload.recipient;
          transfer_recipient_hex = toHex(recipient);
          transfer_amount = amount.toString();
          // Recipient balance overflow check (defence; extremely unlikely).
          const recipientBal = chain_get_balance(transfer_recipient_hex);
          if (
            transfer_recipient_hex !== v.sender_hex &&
            recipientBal + amount > tx.U128_MAX
          ) {
            status = "failed";
            error = "STATE_BALANCE_OVERFLOW";
          } else {
            events.push({
              type: "TransferEvent",
              from: v.sender_hex,
              to: transfer_recipient_hex,
              amount: transfer_amount
            });
          }
        }
      }

      const receipt = {
        status: status,
        gas_used: v.tx.type === tx.TX_TYPE_TRANSFER
          ? tx.TRANSFER_GAS_USED
          : tx.REGISTRATION_GAS_USED,
        error: error,
        at: now(),
        sender_hex: v.sender_hex,
        signed_bytes_hex: toHex(signedBytes),
        transfer_recipient_hex: transfer_recipient_hex,
        transfer_amount: transfer_amount,
        events: events
      };

      const current = chainState.chain_state_load();
      let next;
      try {
        next = chainState.chain_state_apply_tx(current, v.tx, receipt, v.hash_hex);
      } catch (e) {
        return { ok: false, error: "CHAIN_APPLY_FAILED: " + e.message };
      }

      try {
        chainState.chain_state_save(next);
      } catch (e) {
        return { ok: false, error: "CHAIN_STATE_WRITE_FAILED: " + e.message };
      }

      return { ok: true, tx_hash_hex: v.hash_hex, receipt: receipt };
    }

    async function chain_submit_tx(signedBytes) {
      return chain_tx_execute(signedBytes);
    }

    return Object.freeze({
      chain_id_hex,
      protocol_version,
      chain_tx_encode,
      chain_tx_decode,
      chain_tx_hash,
      chain_tx_validate,
      chain_tx_execute,
      chain_submit_tx,
      chain_get_nonce,
      chain_get_balance,
      chain_dev_faucet,
      chain_get_user,
      chain_get_receipt,
      chain_get_activity
    });
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createLocalChainService = createLocalChainService;
})(window);

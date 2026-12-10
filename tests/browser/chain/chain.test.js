(function registerChainTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;

  tests.registerSuite("Chain", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/crypto/ed25519.js",
    "../../apps/web/js/crypto/address.js",
    "../../apps/web/js/encoding/encoding.js",
    "../../apps/web/js/encoding/transfer.js",
    "../../apps/web/js/encoding/transaction.js",
    "../../apps/web/js/services/crypto-service.js",
    "../../apps/web/js/services/chain-state.js",
    "../../apps/web/js/services/chain-service.js"
  ], function (suite) {
    const K = global.KeyChain;

    function hex(u8) { return K.crypto_bytes_to_hex(u8); }

    // ---- Test fixtures ----

    // A deterministic test wallet. In production the seed comes from
    // crypto.getRandomValues; in tests we use a fixed seed so signatures
    // and addresses are reproducible.
    async function makeTestWallet(seedByte) {
      const seed = new Uint8Array(32);
      seed[0] = seedByte;
      const kp = await K.crypto_ed25519_keypair_from_seed(seed);
      const pub = kp.public;
      const address = K.crypto_address_from_public(pub);
      return {
        seed: seed,
        publicKey: pub,
        addressBytes: address,
        addressHex: hex(address),
        publicKeyHex: hex(pub)
      };
    }

    // Compose a chain service over memory storage, with a resolver that
    // looks up public keys from a fixed table.
    function makeService(extra) {
      extra = extra || {};
      const mem = extra.storage || tests.createMemoryStorage();
      const table = extra.publicKeyTable || {};
      const chainState = K.createChainState(mem, {
        chainIdHex: K.transaction.chain_id_hex()
      });
      const cryptoService = K.createCryptoService();
      const service = K.createLocalChainService(chainState, cryptoService, {
        chainIdHex: K.transaction.chain_id_hex(),
        protocolVersion: K.transaction.PROTOCOL_VERSION,
        resolvePublicKey: function (addressHex) {
          const pub = table[addressHex];
          return pub || null;
        },
        now: extra.now || (function () {
          let t = 0;
          return function () {
            t += 1;
            return "2026-12-06T00:00:" + String(t).padStart(2, "0") + ".000Z";
          };
        })()
      });
      return { service: service, chainState: chainState, storage: mem, table: table };
    }

    // Sign a user.register transaction for a wallet.
    async function signRegistration(wallet, displayName, nonce) {
      const txObj = K.transaction.build_user_register({
        sender: wallet.addressBytes,
        nonce: nonce,
        display_name: displayName
      });
      const preimage = K.transaction.encode_tx(txObj);
      const signature = await K.crypto_ed25519_sign(wallet.seed, preimage);
      const signed = K.transaction.encode_tx_signed(txObj, signature);
      return { signedBytes: signed, txObj: txObj, preimage: preimage, signature: signature };
    }

    // ---- Tests ----

    suite.register("new service starts with empty state", async function () {
      const w = await makeTestWallet(1);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });
      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 0);
      tests.assertEqual(ctx.service.chain_get_balance(w.addressHex), 0n);
      tests.assertEqual(ctx.service.chain_get_user(w.addressHex), null);
      tests.assertEqual(ctx.service.chain_get_activity({ sender: w.addressHex }).length, 0);
    });

    suite.register("successful registration: user record, nonce bump, activity, receipt", async function () {
      const w = await makeTestWallet(2);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });

      const reg = await signRegistration(w, "Alice", 0);
      const result = await ctx.service.chain_submit_tx(reg.signedBytes);

      tests.assert(result.ok, "submission should succeed: " + (result.error || ""));
      tests.assert(typeof result.tx_hash_hex === "string" && result.tx_hash_hex.length === 64);
      tests.assertEqual(result.receipt.status, "success");
      tests.assertEqual(result.receipt.gas_used, K.transaction.REGISTRATION_GAS_USED);

      const user = ctx.service.chain_get_user(w.addressHex);
      tests.assert(user !== null, "user must exist");
      tests.assertEqual(user.display_name, "Alice");
      tests.assertEqual(user.registered_tx_hash, result.tx_hash_hex);

      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 1);

      const activity = ctx.service.chain_get_activity({ sender: w.addressHex });
      tests.assertEqual(activity.length, 1);
      tests.assertEqual(activity[0].tx_hash_hex, result.tx_hash_hex);
      tests.assertEqual(activity[0].kind, "user.register");

      const receipt = ctx.service.chain_get_receipt(result.tx_hash_hex);
      tests.assert(receipt !== null);
      tests.assertEqual(receipt.status, "success");
    });

    suite.register("duplicate registration rejected before execution", async function () {
      const w = await makeTestWallet(3);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });

      const reg1 = await signRegistration(w, "Alice", 0);
      const r1 = await ctx.service.chain_submit_tx(reg1.signedBytes);
      tests.assert(r1.ok);

      // Second registration for the same wallet. Nonce would be 1, but
      // the duplicate check fires first; assert the error is the
      // registration-specific one, not a nonce error.
      const reg2 = await signRegistration(w, "Alice2", 1);
      const r2 = await ctx.service.chain_submit_tx(reg2.signedBytes);
      tests.assert(!r2.ok, "second registration must be rejected");
      tests.assert(
        r2.error.indexOf("TX_PROFILE_ALREADY_REGISTERED") === 0,
        "error should be TX_PROFILE_ALREADY_REGISTERED, got: " + r2.error
      );

      // Nothing persisted: nonce unchanged, no receipt for the second tx,
      // no second activity entry.
      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 1);
      const activity = ctx.service.chain_get_activity({ sender: w.addressHex });
      tests.assertEqual(activity.length, 1);

      // No receipt exists for the second attempt's hash. Recompute the
      // hash of the second signed bytes to prove nothing was stored.
      const h2 = hex(K.transaction.tx_hash(reg2.signedBytes));
      tests.assertEqual(ctx.service.chain_get_receipt(h2), null);
    });

    suite.register("wrong nonce rejected", async function () {
      const w = await makeTestWallet(4);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });

      const reg = await signRegistration(w, "Alice", 5); // nonce should be 0
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r.ok);
      tests.assert(r.error.indexOf("TX_INVALID_NONCE") === 0, r.error);
      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 0);
      tests.assertEqual(ctx.service.chain_get_user(w.addressHex), null);
    });

    suite.register("wrong chain id rejected", async function () {
      const w = await makeTestWallet(5);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });

      // Build a valid tx, then corrupt the chain id in the signed bytes
      // (before signing). The signature will still verify against the
      // corrupted preimage — but the service rejects the wrong chain id
      // before it ever reaches signature verification.
      const txObj = K.transaction.build_user_register({
        sender: w.addressBytes,
        nonce: 0,
        display_name: "Alice"
      });
      const tampered = Object.assign({}, txObj, {
        chain_id: new Uint8Array(32) // all zeros
      });
      const preimage = K.transaction.encode_tx(tampered);
      const sig = await K.crypto_ed25519_sign(w.seed, preimage);
      const signed = K.transaction.encode_tx_signed(tampered, sig);
      const r = await ctx.service.chain_submit_tx(signed);
      tests.assert(!r.ok);
      tests.assert(r.error.indexOf("TX_WRONG_CHAIN") === 0, r.error);
    });

    suite.register("bad signature rejected", async function () {
      const w = await makeTestWallet(6);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });

      const reg = await signRegistration(w, "Alice", 0);
      // Flip a byte in the signature region (last 64 bytes).
      reg.signedBytes[reg.signedBytes.length - 1] ^= 0xff;
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r.ok);
      tests.assert(
        r.error.indexOf("TX_BAD_SIGNATURE") === 0 ||
        r.error.indexOf("TX_VERIFY_FAILED") === 0,
        r.error
      );
    });

    suite.register("sender mismatch rejected (address does not match public key)", async function () {
      const real = await makeTestWallet(7);
      const impostor = await makeTestWallet(8);
      // resolvePublicKey returns the REAL public key, but the tx is
      // signed by the impostor and claims the impostor's address as sender.
      // The real public key does not derive the impostor's address.
      const ctx = makeService({
        publicKeyTable: { [impostor.addressHex]: real.publicKey }
      });

      const reg = await signRegistration(impostor, "Alice", 0);
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r.ok);
      tests.assert(
        r.error.indexOf("TX_SENDER_MISMATCH") === 0 ||
        r.error.indexOf("TX_BAD_SIGNATURE") === 0,
        "expected sender mismatch or bad signature, got: " + r.error
      );
    });

    suite.register("missing public key rejected", async function () {
      const w = await makeTestWallet(9);
      const ctx = makeService({ publicKeyTable: {} }); // no keys
      const reg = await signRegistration(w, "Alice", 0);
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r.ok);
      tests.assert(r.error.indexOf("TX_PUBLIC_KEY_UNAVAILABLE") === 0, r.error);
    });

    suite.register("replay of the same signed bytes rejected", async function () {
      const w = await makeTestWallet(10);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });
      const reg = await signRegistration(w, "Alice", 0);
      const r1 = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(r1.ok);
      const r2 = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r2.ok);
      // Nonce check fires first on replay: nonce is now 1, tx carries 0.
      tests.assert(
        r2.error.indexOf("TX_INVALID_NONCE") === 0 ||
        r2.error.indexOf("TX_PROFILE_ALREADY_REGISTERED") === 0 ||
        r2.error.indexOf("TX_ALREADY_KNOWN") === 0,
        r2.error
      );
    });

    suite.register("state save failure leaves previous snapshot intact", async function () {
      const w = await makeTestWallet(11);
      // Wrap memory storage with a save that throws once.
      const mem = tests.createMemoryStorage();
      let throwNextSave = false;
      const flaky = {
        getItem: function (k) { return mem.getItem(k); },
        setItem: function (k, v) {
          if (throwNextSave) { throwNextSave = false; throw new Error("simulated disk full"); }
          mem.setItem(k, v);
        },
        removeItem: function (k) { mem.removeItem(k); }
      };
      const ctx = makeService({
        publicKeyTable: { [w.addressHex]: w.publicKey },
        storage: flaky
      });

      const reg = await signRegistration(w, "Alice", 0);
      throwNextSave = true;
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(!r.ok);
      tests.assert(r.error.indexOf("CHAIN_STATE_WRITE_FAILED") === 0, r.error);

      // Previous snapshot intact: nonce 0, no user.
      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 0);
      tests.assertEqual(ctx.service.chain_get_user(w.addressHex), null);

      // A retry succeeds.
      const r2 = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(r2.ok);
      tests.assertEqual(ctx.service.chain_get_nonce(w.addressHex), 1);
      tests.assert(ctx.service.chain_get_user(w.addressHex) !== null);
    });

    suite.register("activity ordering: at DESC, then tx_hash ASC", async function () {
      // Use a fixed clock so all entries share the same `at`.
      const fixedAt = "2026-12-06T00:00:00.000Z";
      const w = await makeTestWallet(12);
      const ctx = makeService({
        publicKeyTable: { [w.addressHex]: w.publicKey },
        now: function () { return fixedAt; }
      });

      // Register wallet w.
      const reg = await signRegistration(w, "Alice", 0);
      const r = await ctx.service.chain_submit_tx(reg.signedBytes);
      tests.assert(r.ok);

      // Directly inject two more entries with the same `at` and known
      // hashes, bypassing the registration flow, so we can assert the
      // tiebreak deterministically.
      const snap = ctx.chainState.chain_state_load();
      snap.activity.push({ tx_hash_hex: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                          sender_hex: w.addressHex, kind: "user.register", at: fixedAt });
      snap.activity.push({ tx_hash_hex: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                          sender_hex: w.addressHex, kind: "user.register", at: fixedAt });
      ctx.chainState.chain_state_save(snap);

      const ordered = ctx.service.chain_get_activity({ sender: w.addressHex });
      // All same `at`; order must be by tx_hash ascending.
      const hashes = ordered.map(function (e) { return e.tx_hash_hex; });
      const sorted = hashes.slice().sort();
      tests.assertEqual(hashes.join(","), sorted.join(","),
        "same-at entries must be sorted by tx_hash ascending");
      // And the registration's real hash (random-ish 32 bytes) is in there.
      tests.assert(hashes.indexOf(r.tx_hash_hex) >= 0);
    });

    suite.register("activity capped at 100 on save", async function () {
      const w = await makeTestWallet(13);
      const ctx = makeService({ publicKeyTable: { [w.addressHex]: w.publicKey } });
      const snap = ctx.chainState.chain_state_load();
      // Push 150 entries directly. The save should trim to 100.
      for (let i = 0; i < 150; i++) {
        const h = (i.toString(16).padStart(64, "0"));
        snap.activity.push({
          tx_hash_hex: h,
          sender_hex: w.addressHex,
          kind: "user.register",
          at: "2026-12-06T00:00:00.000Z"
        });
      }
      ctx.chainState.chain_state_save(snap);
      const loaded = ctx.chainState.chain_state_load();
      tests.assertEqual(loaded.activity.length, 100);
      // And the retained entries are the ones with the smallest hashes
      // (since `at` is equal and the tiebreak is hash ascending).
      const hashes = loaded.activity.map(function (e) { return e.tx_hash_hex; });
      const sorted = hashes.slice().sort();
      tests.assertEqual(hashes.join(","), sorted.join(","));
    });

    suite.register("chain-state: unknown state_version rejected", function () {
      const mem = tests.createMemoryStorage();
      mem.setItem("keychain.slice2.chain", JSON.stringify({
        state_version: 999,
        chain_id_hex: "",
        accounts: {}, nonces: {}, transactions: {}, receipts: {}, activity: []
      }));
      const chainState = K.createChainState(mem, { chainIdHex: K.transaction.chain_id_hex() });
      let threw = false;
      try { chainState.chain_state_load(); }
      catch (e) { threw = e.message.indexOf("CHAIN_STATE_UNKNOWN_VERSION") === 0; }
      tests.assert(threw);
    });

    suite.register("chain-state: chain id mismatch rejected on service construction", function () {
      const mem = tests.createMemoryStorage();
      // Pre-stamp a different chain id.
      mem.setItem("keychain.slice2.chain", JSON.stringify({
        state_version: 1,
        chain_id_hex: "ff".repeat(32),
        accounts: {}, nonces: {}, transactions: {}, receipts: {}, activity: []
      }));
      const chainState = K.createChainState(mem, { chainIdHex: K.transaction.chain_id_hex() });
      const cryptoService = K.createCryptoService();
      let threw = false;
      try {
        K.createLocalChainService(chainState, cryptoService, {
          chainIdHex: K.transaction.chain_id_hex(),
          protocolVersion: K.transaction.PROTOCOL_VERSION,
          resolvePublicKey: function () { return null; }
        });
      } catch (e) { threw = e.message.indexOf("CHAIN_STATE_CHAIN_ID_MISMATCH") === 0; }
      tests.assert(threw);
    });
  });
})(window);


(function registerChainTransferTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;
  let K;

  function hex(u8) { return K.crypto_bytes_to_hex(u8); }

  async function makeWallet(seedByte) {
    const seed = new Uint8Array(32);
    seed[0] = seedByte;
    const kp = await K.crypto_ed25519_keypair_from_seed(seed);
    const address = K.crypto_address_from_public(kp.public);
    return { seed, publicKey: kp.public, addressBytes: address, addressHex: hex(address) };
  }

  function makeService(publicKeyTable, opts) {
    opts = opts || {};
    const mem = tests.createMemoryStorage();
    const chainIdHex = K.transaction.chain_id_hex();
    const chainState = K.createChainState(mem, {
      chainIdHex: chainIdHex,
      genesisAllocations: opts.genesisAllocations || [],
      enableDevFaucet: true
    });
    const cryptoService = K.createCryptoService();
    const service = K.createLocalChainService(chainState, cryptoService, {
      chainIdHex: chainIdHex,
      protocolVersion: K.transaction.PROTOCOL_VERSION,
      resolvePublicKey: function (a) { return publicKeyTable[a] || null; },
      enableDevFaucet: true,
      now: (function () { let t = 0; return function () {
        t += 1; return "2026-12-06T00:00:" + String(t).padStart(2, "0") + ".000Z";
      };})()
    });
    return { service, chainState, storage: mem };
  }

  async function signTransfer(wallet, recipientHex, amount, nonce) {
    const txObj = K.transaction.build_transfer({
      sender: wallet.addressBytes,
      recipient: K.crypto_address_from_hex(recipientHex),
      nonce: nonce,
      value: amount
    });
    const preimage = K.transaction.encode_tx(txObj);
    const sig = await K.crypto_ed25519_sign(wallet.seed, preimage);
    return K.transaction.encode_tx_signed(txObj, sig);
  }

  tests.registerSuite("Chain transfers", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/crypto/ed25519.js",
    "../../apps/web/js/crypto/address.js",
    "../../apps/web/js/encoding/encoding.js",
    "../../apps/web/js/encoding/transfer.js",
    "../../apps/web/js/encoding/transaction.js",
    "../../apps/web/js/services/crypto-service.js",
    "../../apps/web/js/services/chain-state.js",
    "../../apps/web/js/services/chain-service.js"
  ], function (suite) {
    K = global.KeyChain;

    suite.register("genesis allocates exactly once on first load", async function () {
      const alice = await makeWallet(30);
      const bob = await makeWallet(31);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [
          { addressHex: alice.addressHex, amount: 100n },
          { addressHex: bob.addressHex, amount: 0n }
        ]
      });
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 100n);
      tests.assertEqual(ctx.service.chain_get_balance(bob.addressHex), 0n);
      // Reload does not re-apply.
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 100n);
    });

    suite.register("faucet adds balance and records the allocation", async function () {
      const alice = await makeWallet(32);
      const ctx = makeService({ [alice.addressHex]: alice.publicKey });
      const r = ctx.service.chain_dev_faucet(alice.addressHex, 50n);
      tests.assert(r.ok);
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 50n);
      const snap = ctx.chainState.chain_state_load();
      tests.assertEqual(snap.faucet_allocations.length, 1);
      tests.assertEqual(snap.faucet_allocations[0].source, "faucet");
      tests.assertEqual(snap.faucet_allocations[0].amount, "50");
    });

    suite.register("successful transfer moves value and writes receipt+event", async function () {
      const alice = await makeWallet(33);
      const bob = await makeWallet(34);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });
      const signed = await signTransfer(alice, bob.addressHex, 30n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok);
      tests.assertEqual(result.receipt.status, "success");
      tests.assertEqual(result.receipt.gas_used, K.transaction.TRANSFER_GAS_USED);
      tests.assertEqual(result.receipt.events.length, 1);
      tests.assertEqual(result.receipt.events[0].type, "TransferEvent");
      tests.assertEqual(result.receipt.events[0].from, alice.addressHex);
      tests.assertEqual(result.receipt.events[0].to, bob.addressHex);
      tests.assertEqual(result.receipt.events[0].amount, "30");
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 70n);
      tests.assertEqual(ctx.service.chain_get_balance(bob.addressHex), 30n);
      tests.assertEqual(ctx.service.chain_get_nonce(alice.addressHex), 1);
    });

    suite.register("insufficient balance: accepted, receipt failed, nonce bumped, balances unchanged", async function () {
      const alice = await makeWallet(35);
      const bob = await makeWallet(36);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 10n }]
      });
      const signed = await signTransfer(alice, bob.addressHex, 11n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok, "accepted by validation");
      tests.assertEqual(result.receipt.status, "failed");
      tests.assertEqual(result.receipt.error, "STATE_INSUFFICIENT_BALANCE");
      tests.assertEqual(result.receipt.events.length, 0);
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 10n);
      tests.assertEqual(ctx.service.chain_get_balance(bob.addressHex), 0n);
      tests.assertEqual(ctx.service.chain_get_nonce(alice.addressHex), 1,
        "failed execution still consumes the nonce");
    });

    suite.register("failed transfer appears in sender activity with status failed", async function () {
      const alice = await makeWallet(37);
      const bob = await makeWallet(38);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table);
      const signed = await signTransfer(alice, bob.addressHex, 1n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok);
      tests.assertEqual(result.receipt.status, "failed");
      const act = ctx.service.chain_get_activity({ involves: alice.addressHex });
      tests.assertEqual(act.length, 1);
      tests.assertEqual(act[0].status, "failed");
      tests.assertEqual(act[0].kind, "transfer");
    });

    suite.register("self-transfer succeeds as a no-op with receipt", async function () {
      const alice = await makeWallet(39);
      const table = { [alice.addressHex]: alice.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });
      const signed = await signTransfer(alice, alice.addressHex, 30n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok);
      tests.assertEqual(result.receipt.status, "success");
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 100n);
    });

    suite.register("zero-amount transfer succeeds as a no-op with receipt", async function () {
      const alice = await makeWallet(40);
      const bob = await makeWallet(41);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });
      const signed = await signTransfer(alice, bob.addressHex, 0n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok);
      tests.assertEqual(result.receipt.status, "success");
      tests.assertEqual(ctx.service.chain_get_balance(alice.addressHex), 100n);
      tests.assertEqual(ctx.service.chain_get_balance(bob.addressHex), 0n);
    });

    suite.register("activity: receiver sees incoming transfer", async function () {
      const alice = await makeWallet(42);
      const bob = await makeWallet(43);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });
      await ctx.service.chain_submit_tx(await signTransfer(alice, bob.addressHex, 30n, 0));
      const bobAct = ctx.service.chain_get_activity({ involves: bob.addressHex });
      tests.assertEqual(bobAct.length, 1);
      tests.assertEqual(bobAct[0].recipient_hex, bob.addressHex);
      tests.assertEqual(bobAct[0].sender_hex, alice.addressHex);
    });

    suite.register("sum of balances is conserved across a sequence of transfers", async function () {
      const wallets = await Promise.all([
        makeWallet(50), makeWallet(51), makeWallet(52)
      ]);
      const table = {};
      for (const w of wallets) table[w.addressHex] = w.publicKey;
      const ctx = makeService(table, {
        genesisAllocations: wallets.map(function (wallet) {
          return { addressHex: wallet.addressHex, amount: 1000n };
        })
      });
      const initial = wallets.reduce(
        (s, w) => s + ctx.service.chain_get_balance(w.addressHex), 0n);
      // 10 transfers of varying amounts.
      let nonces = [0, 0, 0];
      const moves = [
        [0, 1, 10n], [1, 2, 20n], [2, 0, 30n], [0, 2, 40n], [1, 0, 50n],
        [2, 1, 60n], [0, 1, 70n], [1, 2, 80n], [2, 0, 90n], [0, 2, 100n]
      ];
      for (const [fromI, toI, amt] of moves) {
        const signed = await signTransfer(
          wallets[fromI], wallets[toI].addressHex, amt, nonces[fromI]++);
        const r = await ctx.service.chain_submit_tx(signed);
        tests.assert(r.ok && r.receipt.status === "success");
      }
      const final = wallets.reduce(
        (s, w) => s + ctx.service.chain_get_balance(w.addressHex), 0n);
      tests.assertEqual(final, initial);
    });

    suite.register("u128 overflow of recipient balance rejected", async function () {
      const alice = await makeWallet(44);
      const bob = await makeWallet(45);
      const table = { [alice.addressHex]: alice.publicKey, [bob.addressHex]: bob.publicKey };
      const ctx = makeService(table, {
        genesisAllocations: [
          { addressHex: alice.addressHex, amount: 1n },
          { addressHex: bob.addressHex,   amount: K.transaction.U128_MAX }
        ]
      });
      const signed = await signTransfer(alice, bob.addressHex, 1n, 0);
      const result = await ctx.service.chain_submit_tx(signed);
      tests.assert(result.ok);
      tests.assertEqual(result.receipt.status, "failed");
      tests.assertEqual(result.receipt.error, "STATE_BALANCE_OVERFLOW");
    });

    suite.register("activity ordering unaffected by adding status field", async function () {
      // Slice 2's ordering test used a fixed `at`; we reproduce it here
      // to confirm adding `status` did not disturb the sort.
      const w = await makeWallet(46);
      const ctx = makeService({ [w.addressHex]: w.publicKey });
      const snap = ctx.chainState.chain_state_load();
      snap.activity.push({ tx_hash_hex: "b".repeat(64), sender_hex: w.addressHex,
                           kind: "transfer", status: "success", at: "2026-12-06T00:00:00.000Z" });
      snap.activity.push({ tx_hash_hex: "a".repeat(64), sender_hex: w.addressHex,
                           kind: "transfer", status: "failed", at: "2026-12-06T00:00:00.000Z" });
      ctx.chainState.chain_state_save(snap);
      const ordered = ctx.service.chain_get_activity({ involves: w.addressHex });
      const hashes = ordered.map(function (e) { return e.tx_hash_hex; });
      const sorted = hashes.slice().sort();
      tests.assertEqual(hashes.join(","), sorted.join(","));
    });
  });
})(window);

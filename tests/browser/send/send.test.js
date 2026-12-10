(function registerSendTests(global) {
  "use strict";
  const tests = global.KeyChainBrowserTests;
  let K;

  function hex(u8) { return K.crypto_bytes_to_hex(u8); }

  async function makeWallet(seedByte) {
    const seed = new Uint8Array(32);
    seed[0] = seedByte;
    const kp = await K.crypto_ed25519_keypair_from_seed(seed);
    const address = K.crypto_address_from_public(kp.public);
    return { seed, publicKey: kp.public, addressBytes: address, addressHex: hex(address),
             publicKeyHex: hex(kp.public) };
  }

  // Minimal DOM shim, same shape as register tests use.
  function makeShim(addressHex) {
    const handlers = {}; const elements = {};
    function el(id) {
      if (!elements[id]) elements[id] = {
        value: id === "send-wallet" ? addressHex : "",
        checked: false, textContent: "", className: "",
        disabled: false, parentElement: { classList: { toggle: function () {} } },
        addEventListener: function (t, f) { handlers[id + ":" + t] = f; }
      };
      return elements[id];
    }
    return {
      root: { querySelector: function (sel) { return el(sel.replace(/^#/, "")); } },
      elements,
      set: function (id, v) { el(id).value = v; },
      check: function (id) { el(id).checked = true; },
      click: function (id) { el(id).checked = true; },
      trigger: function (id, t) { const f = handlers[id + ":" + t]; if (f) return f({ preventDefault: function(){} }); }
    };
  }

  function makeDeps(wallet, opts) {
    opts = opts || {};
    const mem = tests.createMemoryStorage();
    const chainIdHex = K.transaction.chain_id_hex();
    const chainState = K.createChainState(mem, {
      chainIdHex: chainIdHex,
      genesisAllocations: opts.genesisAllocations || [],
      enableDevFaucet: true
    });
    const cryptoService = K.createCryptoService();
    const table = {}; table[wallet.addressHex] = wallet.publicKey;
    if (opts.extraWallets) for (const w of opts.extraWallets) table[w.addressHex] = w.publicKey;
    const chainService = K.createLocalChainService(chainState, cryptoService, {
      chainIdHex: chainIdHex,
      protocolVersion: K.transaction.PROTOCOL_VERSION,
      resolvePublicKey: function (a) { return table[a] || null; },
      enableDevFaucet: true,
      now: function () { return "2026-12-06T00:00:00.000Z"; }
    });
    const keystoreService = {
      keystore_list: function () {
        const list = [{ addressHex: wallet.addressHex, publicKeyHex: wallet.publicKeyHex, label: "Test" }];
        if (opts.extraWallets) for (const w of opts.extraWallets)
          list.push({ addressHex: w.addressHex, publicKeyHex: w.publicKeyHex, label: "Test2" });
        return list;
      },
      keystore_sign: async function (pass, addr, bytes) {
        if (pass !== "test-pass") throw new Error("KEYSTORE_INVALID_PASSPHRASE");
        const w = [wallet].concat(opts.extraWallets || []).find(x => x.addressHex === addr);
        if (!w) throw new Error("KEYSTORE_NOT_FOUND");
        if (!(bytes instanceof Uint8Array)) throw new Error("expected Uint8Array");
        const sig = await K.crypto_ed25519_sign(w.seed, bytes);
        return hex(sig);
      }
    };
    return { chainService, keystoreService, chainState };
  }

  tests.registerSuite("Send", [
    "../../apps/web/js/crypto/sha256.js",
    "../../apps/web/js/crypto/ed25519.js",
    "../../apps/web/js/crypto/address.js",
    "../../apps/web/js/encoding/encoding.js",
    "../../apps/web/js/encoding/transfer.js",
    "../../apps/web/js/encoding/transaction.js",
    "../../apps/web/js/services/crypto-service.js",
    "../../apps/web/js/services/chain-state.js",
    "../../apps/web/js/services/chain-service.js",
    "../../apps/web/js/features/send/send-view.js",
    "../../apps/web/js/features/send/send-feature.js"
  ], function (suite) {
    K = global.KeyChain;

    suite.register("checkpoint: send 30, both balances update", async function () {
      const alice = await makeWallet(60);
      const bob = await makeWallet(61);
      const deps = makeDeps(alice, {
        extraWallets: [bob],
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });

      const view = K.sendViews.renderSendView(deps, {
        params: { addressHex: alice.addressHex },
        navigate: function () {}
      });
      const shim = makeShim(alice.addressHex);
      view.onMount(shim.root);

      shim.set("send-recipient", bob.addressHex);
      shim.set("send-amount", "30");
      shim.check("send-confirm");
      shim.set("send-pass", "test-pass");

      // The view navigates via setTimeout; the shim's navigate is a no-op.
      await shim.trigger("send-form", "submit");
      await new Promise(function (r) { setTimeout(r, 500); });

      tests.assertEqual(deps.chainService.chain_get_balance(alice.addressHex), 70n);
      tests.assertEqual(deps.chainService.chain_get_balance(bob.addressHex), 30n);
    });

    suite.register("send form rejects insufficient balance via failed receipt", async function () {
      const alice = await makeWallet(62);
      const bob = await makeWallet(63);
      const deps = makeDeps(alice, {
        extraWallets: [bob],
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 10n }]
      });
      const view = K.sendViews.renderSendView(deps, {
        params: { addressHex: alice.addressHex }, navigate: function () {}
      });
      const shim = makeShim(alice.addressHex);
      view.onMount(shim.root);
      shim.set("send-recipient", bob.addressHex);
      shim.set("send-amount", "11");
      shim.check("send-confirm");
      shim.set("send-pass", "test-pass");
      await shim.trigger("send-form", "submit");
      await new Promise(function (r) { setTimeout(r, 500); });
      // Balances unchanged; nonce consumed.
      tests.assertEqual(deps.chainService.chain_get_balance(alice.addressHex), 10n);
      tests.assertEqual(deps.chainService.chain_get_balance(bob.addressHex), 0n);
      tests.assertEqual(deps.chainService.chain_get_nonce(alice.addressHex), 1);
    });

    suite.register("send form rejects invalid recipient locally", async function () {
      const alice = await makeWallet(64);
      const deps = makeDeps(alice, {
        genesisAllocations: [{ addressHex: alice.addressHex, amount: 100n }]
      });
      const view = K.sendViews.renderSendView(deps, {
        params: { addressHex: alice.addressHex }, navigate: function () {}
      });
      const shim = makeShim(alice.addressHex);
      view.onMount(shim.root);
      shim.set("send-recipient", "not-hex");
      shim.set("send-amount", "1");
      shim.check("send-confirm");
      shim.set("send-pass", "test-pass");
      await shim.trigger("send-form", "submit");
      // No transaction was submitted; nonce unchanged.
      tests.assertEqual(deps.chainService.chain_get_nonce(alice.addressHex), 0);
    });

    suite.register("send feature exposes two routes", async function () {
      const alice = await makeWallet(65);
      const deps = makeDeps(alice);
      const feature = K.createSendFeature({
        chainService: deps.chainService, keystoreService: deps.keystoreService
      });
      const paths = feature.routes.map(function (r) { return r.path; });
      tests.assertEqual(paths.join(","), "/send,/send/:addressHex");
    });
  });
})(window);

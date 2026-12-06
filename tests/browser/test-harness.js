(function initBrowserTestHarness(global) {
  "use strict";

  const registeredTests = [];
  const registeredSuites = [];
  const loadedScripts = Object.create(null);

  function register(name, body) {
    if (typeof name !== "string" || typeof body !== "function") {
      throw new Error("A browser test requires a name and a test function.");
    }

    registeredTests.push({ name: name, body: body });
  }

  function registerSuite(name, scripts, setup) {
    if (
      typeof name !== "string" ||
      !Array.isArray(scripts) ||
      typeof setup !== "function"
    ) {
      throw new Error("A browser test suite requires a name, scripts, and setup function.");
    }

    registeredSuites.push({
      name: name,
      scripts: scripts.slice(),
      setup: setup
    });
  }

  function assert(condition, message) {
    if (!condition) {
      throw new Error(message || "Assertion failed.");
    }
  }

  function assertEqual(actual, expected, message) {
    if (actual !== expected) {
      throw new Error(
        (message ? message + " " : "") +
          "Expected " +
          JSON.stringify(expected) +
          ", received " +
          JSON.stringify(actual) +
          "."
      );
    }
  }

  function createMemoryStorage() {
    const data = Object.create(null);

    return Object.freeze({
      getItem: function (key) {
        return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
      },
      setItem: function (key, value) {
        data[key] = String(value);
      }
    });
  }

  function createIsolatedAccountService() {
    const storage = createMemoryStorage();
    const cryptoService = global.KeyChain.createCryptoService();
    const keystoreService = global.KeyChain.createKeystoreService(
      cryptoService,
      { storage: storage }
    );
    const registry = global.KeyChain.createLocalAccountRegistry(
      keystoreService,
      { storage: storage }
    );
    return global.KeyChain.createAccountService(registry);
  }

  function loadScript(path) {
    const url = new URL(path, global.document.baseURI).href;

    if (loadedScripts[url]) {
      return loadedScripts[url];
    }

    loadedScripts[url] = new Promise(function (resolve, reject) {
      const script = global.document.createElement("script");
      script.src = url;
      script.onload = resolve;
      script.onerror = function () {
        reject(new Error("Could not load browser-test dependency: " + path));
      };
      global.document.head.appendChild(script);
    });

    return loadedScripts[url];
  }

  async function runAll() {
    const results = global.document.getElementById("test-results");
    const summary = global.document.getElementById("test-summary");
    let passed = 0;
    let failed = 0;

    for (const suite of registeredSuites) {
      try {
        for (const script of suite.scripts) {
          await loadScript(script);
        }
        await suite.setup(api);
      } catch (error) {
        registeredTests.push({
          name: suite.name + " setup",
          body: function () {
            throw error;
          }
        });
      }
    }

    if (registeredTests.length === 0) {
      summary.textContent = "No browser tests were registered.";
      summary.className = "fail";
      return;
    }

    for (const test of registeredTests) {
      const item = global.document.createElement("li");

      try {
        await test.body();
        passed += 1;
        item.textContent = "PASS: " + test.name;
      } catch (error) {
        failed += 1;
        item.textContent =
          "FAIL: " +
          test.name +
          " — " +
          (error && error.message ? error.message : String(error));
      }

      results.appendChild(item);
    }

    summary.textContent =
      passed + " passed, " + failed + " failed.";
    summary.className = failed === 0 ? "pass" : "fail";
  }

  const api = Object.freeze({
    register: register,
    registerSuite: registerSuite,
    assert: assert,
    assertEqual: assertEqual,
    createMemoryStorage: createMemoryStorage,
    createIsolatedAccountService: createIsolatedAccountService
  });

  global.KeyChainBrowserTests = api;
  global.addEventListener("load", runAll);
})(window);

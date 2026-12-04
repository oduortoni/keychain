(function initRouter(global) {
  "use strict";

  function parseHash(hash) {
    const fragment = hash.charAt(0) === "#" ? hash.slice(1) : hash;
    const separator = fragment.indexOf("?");
    const rawPath = separator === -1 ? fragment : fragment.slice(0, separator);
    const queryString = separator === -1 ? "" : fragment.slice(separator + 1);
    const path = rawPath || "/";

    return {
      path: path.charAt(0) === "/" ? path : "/" + path,
      query: new URLSearchParams(queryString)
    };
  }

  function matchRoute(pattern, path) {
    const patternSegments = pattern.split("/").filter(Boolean);
    const pathSegments = path.split("/").filter(Boolean);

    if (patternSegments.length !== pathSegments.length) {
      return null;
    }

    const params = {};

    for (let index = 0; index < patternSegments.length; index += 1) {
      const expected = patternSegments[index];
      let actual;

      try {
        actual = decodeURIComponent(pathSegments[index]);
      } catch (error) {
        return null;
      }

      if (expected.charAt(0) === ":") {
        params[expected.slice(1)] = actual;
      } else if (expected !== actual) {
        return null;
      }
    }

    return params;
  }

  function createRouter(root, browser) {
    const host = browser || global;
    const routes = [];
    let notFoundView = function () {
      return {
        title: "Page not found — KeyChain",
        html: "<h1 tabindex=\"-1\">Page not found</h1>"
      };
    };

    function renderView(view, context) {
      const page = view(context);

      if (!page || typeof page.title !== "string" || typeof page.html !== "string") {
        throw new Error("A route must return a page title and HTML.");
      }

      root.innerHTML = page.html;
      host.document.title = page.title;

      const heading = root.querySelector("h1[tabindex=\"-1\"]");
      if (heading) {
        heading.focus();
      }

      if (typeof page.onMount === "function") {
        page.onMount(root);
      }
    }

    function renderRoute() {
      const location = parseHash(host.location.hash);

      for (const route of routes) {
        const params = matchRoute(route.path, location.path);
        if (params) {
          renderView(route.view, {
            params: params,
            query: location.query,
            navigate: router.navigate
          });
          return;
        }
      }

      renderView(notFoundView, {
        path: location.path,
        query: location.query,
        navigate: router.navigate
      });
    }

    const router = {
      registerRoute: function (path, view) {
        if (typeof path !== "string" || typeof view !== "function") {
          throw new Error("A route requires a path and view function.");
        }
        if (routes.some(function (route) { return route.path === path; })) {
          throw new Error("Route already registered: " + path);
        }
        routes.push({ path: path, view: view });
      },
      registerFeature: function (feature) {
        if (!feature || !Array.isArray(feature.routes)) {
          throw new Error("A feature must provide a routes array.");
        }

        feature.routes.forEach(function (route) {
          router.registerRoute(route.path, route.view);
        });

        if (feature.notFound) {
          router.setNotFoundView(feature.notFound);
        }
      },
      setNotFoundView: function (view) {
        if (typeof view !== "function") {
          throw new Error("A not-found view function is required.");
        }
        notFoundView = view;
      },
      navigate: function (path) {
        const hash = path.charAt(0) === "#" ? path : "#" + path;
        host.location.hash = hash;
      },
      start: function () {
        host.addEventListener("hashchange", renderRoute);
        renderRoute();
      },
      render: renderRoute
    };

    return Object.freeze(router);
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.createRouter = createRouter;
})(window);

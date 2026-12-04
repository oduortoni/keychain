# Slice 0: Walking skeleton

Slice 0 proves that a user can create an account in the browser and see the
same account after refreshing the page.

## What is real

- Browser interface
- Account creation action
- Account address display
- Local persistence
- Success and error feedback

## What is emulated

- Blockchain consensus
- Peer-to-peer networking
- Production cryptography
- Distributed storage

## Contract

The interface uses `KeyChain.createAccountService(registry)`.

The local registry is `KeyChain.createLocalAccountRegistry()`.

A future KeyChain node can replace the local registry without changing the
browser interface.

## Client structure

- `js/app.js` composes features and starts the application.
- `js/router.js` owns hash navigation, route matching, document titles, and
  focus on the destination heading.
- `js/features/account/` owns account routes, views, and its public feature API.
- `js/features/error/` provides the error and not-found views.
- `js/account-service.js` defines the account service contract.
- `js/storage/local-account-registry.js` implements that contract with browser
  storage for this slice.

The router API is independent of its hash-based implementation, which keeps
this app usable when opened directly as a local file. Feature routes are
registered by the app composition layer.

## Run the interface

Open:

```text
apps/web/index.html
```

The account and error screens are rendered by JavaScript and use hash routes;
navigation between them does not load another HTML document.

## Run the tests

Open:

```text
tests/browser/index.html
```

## Definition of done

- A user can create an account.
- The account address is displayed.
- The address can be copied.
- The account remains available after a page refresh.
- The account-service contract is separate from the interface.
- The browser tests pass.

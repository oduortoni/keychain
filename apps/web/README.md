# KeyChain browser app

The browser app provides separate account and wallet features. Users can
create a wallet protected by a passphrase, view its address, sign a message,
and verify the signature against the wallet address.

## Current functionality

- Create and persist accounts and wallets in browser storage.
- Encrypt wallet private keys at rest with AES-GCM using a PBKDF2-derived key.
- Unlock a wallet with its passphrase to sign a message.
- Verify the signature against the public key's derived address.
- Reject signatures for modified messages.
- Copy account and wallet addresses where the browser supports clipboard access.

Wallet key storage is a browser-backed implementation of the keystore contract,
not production-grade key management. The Ed25519 implementation is educational
and unaudited; do not use it to protect production-value keys. Hardware wallets,
multi-device recovery, blockchain consensus, and peer-to-peer networking are
not implemented.

## Features and routes

- `js/features/account/` owns account creation and account details. Account
  screens are available at `#/account` and `#/account/:accountId`.
- `js/features/wallet/` owns wallet creation, wallet details, message signing,
  and signature verification. Create a wallet at `#/`; view a wallet at
  `#/wallet/:address`, where `address` is its hexadecimal `addressHex`.
- `js/features/error/` provides the error and not-found views.

The wallet feature is exposed as `KeyChain.createWalletFeature`. It depends on
the keystore and crypto services. Its views pass the wallet's `addressHex` to
the unchanged `keystore_sign(passphrase, address, message)` contract.

## Services and storage

- `js/app.js` composes services and features, then starts the router.
- `js/router.js` handles hash navigation, route matching, document titles, and
  focus on the destination heading.
- `js/services/account-service.js` defines the account CRUD interface.
- `js/storage/local-account-registry.js` implements that interface by storing
  account metadata and using the keystore wallet address as the account ID.
- `js/services/keystore-service.js` creates wallets, encrypts private keys,
  and handles passphrase-gated signing and public-key export.
- `js/services/crypto-service.js` adapts crypto primitives to the named
  Development Specification contracts.
- `js/crypto/` contains SHA-256, Ed25519, and address-derivation primitives.

## Run the app

Open `apps/web/index.html` in a modern browser with WebCrypto support. The
application uses hash routes and does not load a new HTML page for navigation.

## Run the browser tests

Open `tests/browser/index.html`. The test suites are grouped by concern under
`tests/browser/account/`, `tests/browser/wallet/`, and
`tests/browser/crypto/`.

The account tests cover account creation, retrieval, existence checks, and
routing. The wallet tests cover encrypted creation, passphrase-gated signing,
wallet-address routing, and signature verification. The crypto tests cover
hashing and Ed25519 behavior.

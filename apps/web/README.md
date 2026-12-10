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
- `js/features/register/` owns display-name registration and public profile
  pages at `#/register`, `#/register/:addressHex`, and `#/user/:addressHex`.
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

## Public profiles and registration

A wallet can register one public display name on the local chain. The
registration is signed by the wallet's keystore and stored in the chain
snapshot; profile pages are public and do not require a wallet or passphrase.
The register form requires confirmation that the name will be public and
counts the 64-byte UTF-8 limit before submission.

- `#/register` lets the user choose a wallet stored in this browser.
- `#/register/:addressHex` opens registration for a specific local wallet.
- `#/user/:addressHex` shows a public profile or an unregistered-address
  state, along with up to five recent activity entries.
- Wallet and account detail pages link to the public profile.

The canonical transaction codec and local chain service validate the
signature, sender address, nonce, chain ID, and registration rules. A
successful registration updates the user record, nonce, transaction,
receipt, and activity in one persisted snapshot.

The snapshot is stored under `keychain.slice2.chain`. It contains a
`state_version`, `chain_id_hex`, and maps for `accounts`, `nonces`,
`transactions`, and `receipts`, plus a capped `activity` list. The state
version is currently `1`; unknown versions and a mismatched chain ID are
rejected rather than silently migrated. Activity is capped at 100 entries
and ordered by timestamp descending, then transaction hash ascending.
localStorage does not provide multi-tab transactions, so concurrent writers
are not reconciled.

This is a single-browser local chain, not a consensus network. Gas fields
are fixed protocol placeholders; computation is not metered. Display names
are plaintext and publicly visible. Profile updates, peer-to-peer networking,
hardware wallets, and multi-device recovery are not implemented.

## Run the app

Open `apps/web/index.html` in a modern browser with WebCrypto support. The
application uses hash routes and does not load a new HTML page for navigation.

## Run the browser tests

Open `tests/browser/index.html`. The test suites are grouped by concern under
`tests/browser/account/`, `tests/browser/wallet/`, `tests/browser/crypto/`,
`tests/browser/encoding/`, `tests/browser/chain/`, and
`tests/browser/register/`.

The account tests cover account creation, retrieval, existence checks, and
routing. The wallet tests cover encrypted creation, passphrase-gated signing,
wallet-address routing, and signature verification. The crypto tests cover
hashing and Ed25519 behavior. The encoding and transaction tests cover
canonical byte layouts; chain tests cover validation, execution, persistence,
and activity ordering; register tests exercise the registration checkpoint
and public-profile states.


## Send and receive native value

Adds a second transaction type (`0x02`, transfer) and a `balances` map
to chain state. Transfers carry value in the wire's `value` field (the
first time it is nonzero) and a 33-byte payload of
`payload_version(0x01) || recipient(32)`.

### Genesis and the dev faucet

Genesis allocations are applied exactly once when the chain snapshot is
first created, keyed by the chain ID. Changing genesis config does not
retroactively fund existing browser profiles. To add balance to an
existing address, use the **dev faucet**:

```js
KeyChain.createLocalChainService(...).chain_dev_faucet(addressHex, 100n)
```

### Try a transfer

The app creates or reuses **Demo Alice** and **Demo Bob** wallets in this
browser and logs their addresses to the developer console. Alice receives
100 raw units once; Bob starts with zero. Both demo wallets use the
development-only passphrase `demo-passphrase`. Do not use these demo
credentials for real funds.

1. Copy Alice's address from the console and open `#/send/<alice-address>`.
2. Paste Bob's address as the recipient and enter an amount (for example,
   `30`); transfer amounts are raw units.
3. Confirm the recipient and amount, enter `demo-passphrase`, and submit.
4. Open `#/user/<bob-address>` to view Bob's updated balance and activity.

The wallets and their addresses persist in this browser's local storage.

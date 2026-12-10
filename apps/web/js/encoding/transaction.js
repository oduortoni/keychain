/*
 * KeyChain transaction — schema, codecs, preimage, hash.
 *
 * The transaction has one canonical byte layout (positional, little-endian).
 * The signed preimage is the encoded transaction WITHOUT the signature field.
 * The on-disk/signed form appends the 64-byte signature.
 * The transaction hash is SHA-256 of the signed form (decision §10).
 *
 * Wire layout (all LE):
 *   offset  size  field
 *   0       32    chain_id
 *   32      4     protocol_version (u32)
 *   36      1     type (u8)
 *   37      32    sender (address bytes)
 *   69      8     nonce (u64)
 *   77      8     gas_limit (u64)
 *   85      8     gas_price (u64)
 *   93      16    value (u128)
 *   109     4     payload_length (u32)
 *   113     N     payload
 *   -- end of signed preimage --
 *   113+N   64    signature
 *
 * Payload schema for type = 0x01 (user.register):
 *   offset  size  field
 *   0       1     payload_version (u8)   -- 0x01
 *   1       2     display_name_length (u16 LE)
 *   3       L     display_name_utf8 (L bytes, max 64)
 */
(function initTransaction(global) {
  "use strict";

  const CHAIN_ID_UTF8 = "keychain-local-dev-v1";
  const PROTOCOL_VERSION = 1;
  const TX_TYPE_USER_REGISTER = 0x01;
  // After the existing TX_TYPE_USER_REGISTER line, add:
  const TX_TYPE_TRANSFER = 0x02;
  const TRANSFER_GAS_LIMIT = 21000;
  const TRANSFER_GAS_USED  = 21000;
  const U128_MAX = (1n << 128n) - 1n;

  const REGISTRATION_PAYLOAD_VERSION = 0x01;
  const REGISTRATION_GAS_LIMIT = 21000;
  const REGISTRATION_GAS_USED = 21000;
  const MAX_DISPLAY_NAME_BYTES = 64;

  const enc = global.KeyChain.encoding;
  const sha = global.KeyChain.crypto_sha256;
  const utf8 = global.KeyChain.crypto_utf8_encode;
  const toHex = global.KeyChain.crypto_bytes_to_hex;
  const fromHex = global.KeyChain.crypto_hex_to_bytes;

  if (!enc || !sha || !utf8) {
    throw new Error(
      "transaction.js: encoding.js and sha256.js must load before transaction.js"
    );
  }
  const tf = global.KeyChain.transfer;
  if (!tf) throw new Error("transfer.js must load before transaction.js");

  // Keep the canonical bytes private; callers receive a copy through the API.
  const CHAIN_ID = sha(utf8(CHAIN_ID_UTF8));

  function txError(code, detail) {
    const e = new Error("TX_" + code + ": " + detail);
    e.code = "TX_" + code;
    return e;
  }

  function writeRawBytes(w, bytes) {
    for (let i = 0; i < bytes.length; i++) enc.write_u8(w, bytes[i]);
  }

  function readRawBytes(r, length) {
    const bytes = new Uint8Array(length);
    for (let i = 0; i < length; i++) bytes[i] = enc.read_u8(r);
    return bytes;
  }

  // ---- Payload codecs ----

  function encodeUserRegisterPayload(displayName) {
    if (typeof displayName !== "string") {
      throw txError("INVALID_DISPLAY_NAME", "display name must be a string");
    }
    const bytes = utf8(displayName);
    if (bytes.length === 0) {
      throw txError("INVALID_DISPLAY_NAME", "display name must not be empty");
    }
    if (bytes.length > MAX_DISPLAY_NAME_BYTES) {
      throw txError("INVALID_DISPLAY_NAME",
        "display name is " + bytes.length + " bytes; maximum is " + MAX_DISPLAY_NAME_BYTES);
    }
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      // Reject C0 controls (0x00–0x1F) and DEL (0x7F). UTF-8 continuation
      // bytes are >= 0x80, so this only catches ASCII control characters.
      if (b < 0x20 || b === 0x7f) {
        throw txError("INVALID_DISPLAY_NAME", "display name contains control characters");
      }
    }
    const w = enc.createWriter();
    enc.write_u8(w, REGISTRATION_PAYLOAD_VERSION);
    // u16 length: cast through u32 writer and assert range, since we have
    // a u32 writer but the schema wants u16.
    if (bytes.length > 0xffff) {
      throw txError("INVALID_DISPLAY_NAME", "display name exceeds u16 length");
    }
    const lenBytes = new Uint8Array([bytes.length & 0xff, (bytes.length >> 8) & 0xff]);
    enc.write_u8(w, lenBytes[0]);
    enc.write_u8(w, lenBytes[1]);
    writeRawBytes(w, bytes);
    return enc.writer_finish(w);
  }

  function decodeUserRegisterPayload(payloadBytes) {
    const r = enc.createReader(payloadBytes);
    const version = enc.read_u8(r);
    if (version !== REGISTRATION_PAYLOAD_VERSION) {
      throw txError("UNKNOWN_PAYLOAD_VERSION",
        "payload_version " + version + " not supported");
    }
    const b0 = enc.read_u8(r);
    const b1 = enc.read_u8(r);
    const nameLen = b0 | (b1 << 8);
    if (nameLen === 0) throw txError("INVALID_DISPLAY_NAME", "empty display name");
    if (nameLen > MAX_DISPLAY_NAME_BYTES) {
      throw txError("INVALID_DISPLAY_NAME",
        "display name " + nameLen + " bytes exceeds maximum");
    }
    const nameBytes = readRawBytes(r, nameLen);
    let displayName;
    try {
      displayName = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
    } catch (e) {
      throw txError("INVALID_DISPLAY_NAME", "display name is not valid UTF-8");
    }
    enc.reader_assert_empty(r);
    return { kind: "user.register", display_name: displayName };
  }

  // ---- Transaction codecs ----

  function build_user_register(input) {
    if (!input || typeof input !== "object") throw txError("INVALID_ARGUMENT", "missing input");
    const { sender, nonce, display_name } = input;
    if (!(sender instanceof Uint8Array) || sender.length !== 32) {
      throw txError("INVALID_ARGUMENT", "sender must be Uint8Array(32)");
    }
    if (!Number.isInteger(nonce) || nonce < 0) {
      throw txError("INVALID_ARGUMENT", "nonce must be a non-negative integer");
    }
    const payload = encodeUserRegisterPayload(display_name);
    return Object.freeze({
      chain_id: CHAIN_ID,
      protocol_version: PROTOCOL_VERSION,
      type: TX_TYPE_USER_REGISTER,
      sender,
      nonce,
      gas_limit: REGISTRATION_GAS_LIMIT,
      gas_price: 0,
      value: 0n,
      payload
    });
  }

  // ---- Transfer ----
  function build_transfer(input) {
    if (!input || typeof input !== "object") throw txError("INVALID_ARGUMENT", "missing input");
    const { sender, recipient, nonce, value } = input;
    if (!(sender instanceof Uint8Array) || sender.length !== 32) {
      throw txError("INVALID_ARGUMENT", "sender must be Uint8Array(32)");
    }
    if (!(recipient instanceof Uint8Array) || recipient.length !== 32) {
      throw txError("INVALID_RECIPIENT", "recipient must be Uint8Array(32)");
    }
    if (!Number.isInteger(nonce) || nonce < 0) {
      throw txError("INVALID_ARGUMENT", "nonce must be a non-negative integer");
    }
    let v;
    if (typeof value === "bigint") v = value;
    else if (typeof value === "number") {
      if (!Number.isInteger(value) || value < 0) {
        throw txError("INVALID_ARGUMENT", "value must be a non-negative integer");
      }
      v = BigInt(value);
    } else {
      throw txError("INVALID_ARGUMENT", "value must be number or BigInt");
    }
    if (v < 0n) throw txError("INVALID_ARGUMENT", "value must be non-negative");
    if (v > U128_MAX) throw txError("INVALID_AMOUNT", "value exceeds u128");
    const payload = tf.encode_transfer_payload(recipient);
    return Object.freeze({
      chain_id: CHAIN_ID,
      protocol_version: PROTOCOL_VERSION,
      type: TX_TYPE_TRANSFER,
      sender,
      nonce,
      gas_limit: TRANSFER_GAS_LIMIT,
      gas_price: 0,
      value: v,
      payload
    });
  }

  // Encodes the transaction WITHOUT the signature. This is the signed preimage.
  function encode_tx(tx) {
    if (!tx || typeof tx !== "object") throw txError("INVALID_ARGUMENT", "missing tx");
    if (!(tx.chain_id instanceof Uint8Array) || tx.chain_id.length !== 32) {
      throw txError("INVALID_ARGUMENT", "chain_id must be Uint8Array(32)");
    }
    if (!(tx.sender instanceof Uint8Array) || tx.sender.length !== 32) {
      throw txError("INVALID_ARGUMENT", "sender must be Uint8Array(32)");
    }
    const w = enc.createWriter();
    // Fixed-size fields have no length prefix.
    writeRawBytes(w, tx.chain_id);
    enc.write_u32(w, tx.protocol_version);
    enc.write_u8(w, tx.type);
    writeRawBytes(w, tx.sender);
    enc.write_u64(w, tx.nonce);
    enc.write_u64(w, tx.gas_limit);
    enc.write_u64(w, tx.gas_price);
    enc.write_u128(w, tx.value);
    enc.write_bytes(w, tx.payload);
    return enc.writer_finish(w);
  }

  function encode_tx_signed(tx, signature) {
    if (!(signature instanceof Uint8Array) || signature.length !== 64) {
      throw txError("INVALID_SIGNATURE", "signature must be Uint8Array(64)");
    }
    const pre = encode_tx(tx);
    const out = new Uint8Array(pre.length + 64);
    out.set(pre, 0);
    out.set(signature, pre.length);
    return out;
  }

  function decode_tx(bytes) {
    if (!(bytes instanceof Uint8Array)) throw txError("INVALID_ARGUMENT", "bytes must be Uint8Array");
    const r = enc.createReader(bytes);
    const chainId = new Uint8Array(32);
    for (let i = 0; i < 32; i++) chainId[i] = enc.read_u8(r);
    const protocolVersion = enc.read_u32(r);
    const type = enc.read_u8(r);
    const sender = new Uint8Array(32);
    for (let i = 0; i < 32; i++) sender[i] = enc.read_u8(r);
    const nonce = enc.read_u64(r);
    const gasLimit = enc.read_u64(r);
    const gasPrice = enc.read_u64(r);
    const value = enc.read_u128(r);
    const payload = enc.read_bytes(r, 4096);
    // The remainder is either the 64-byte signature (signed form) or empty (unsigned preimage).
    const remaining = enc.reader_remaining(r);
    let signature = null;
    if (remaining === 64) {
      signature = readRawBytes(r, 64);
    } else if (remaining !== 0) {
      throw txError("MALFORMED", "trailing bytes after payload: " + remaining);
    }
    enc.reader_assert_empty(r);

    const tx = Object.freeze({
      chain_id: chainId,
      protocol_version: protocolVersion,
      type,
      sender,
      nonce,
      gas_limit: gasLimit,
      gas_price: gasPrice,
      value,
      payload
    });
    return { tx, signature };
  }

  function tx_hash(signedBytes) {
    return sha(signedBytes);
  }

  function decode_payload(tx) {
    if (!tx || typeof tx !== "object") throw txError("INVALID_ARGUMENT", "missing tx");
    if (tx.type === TX_TYPE_USER_REGISTER) return decodeUserRegisterPayload(tx.payload);
    if (tx.type === TX_TYPE_TRANSFER) return tf.decode_transfer_payload(tx.payload);
    throw txError("UNKNOWN_TYPE", "type 0x" + tx.type.toString(16) + " not supported");
  }

  // ---- Chain-id helpers ----
  function chain_id_hex() { return toHex(CHAIN_ID); }
  function chain_id_bytes() { return CHAIN_ID.slice(); }
  function chain_id_utf8() { return CHAIN_ID_UTF8; }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.transaction = Object.freeze({
    get CHAIN_ID() { return CHAIN_ID.slice(); },
    CHAIN_ID_UTF8,
    PROTOCOL_VERSION,
    TX_TYPE_USER_REGISTER,
    TX_TYPE_TRANSFER,
    REGISTRATION_PAYLOAD_VERSION,
    REGISTRATION_GAS_LIMIT,
    REGISTRATION_GAS_USED,
    MAX_DISPLAY_NAME_BYTES,
    TRANSFER_GAS_LIMIT,
    TRANSFER_GAS_USED,
    U128_MAX,
    chain_id_hex,
    chain_id_bytes,
    chain_id_utf8,
    build_user_register,
    encode_tx,
    encode_tx_signed,
    decode_tx,
    tx_hash,
    decode_payload,
    encode_user_register_payload: encodeUserRegisterPayload,
    decode_user_register_payload: decodeUserRegisterPayload,
    build_transfer,
  });
})(window);

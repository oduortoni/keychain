/*
 * KeyChain canonical encoding — primitives.
 *
 * Byte order: little-endian for all integers.
 * Length prefixes: u32 for bytes, strings, lists, and maps.
 * Map keys: sorted bytewise ascending on their encoded form.
 * One valid byte representation per logical value.
 *
 * Every reader enforces an explicit maximum length/count and rejects
 * trailing bytes via encoding_reader_assert_empty. Errors are thrown as
 * Error with a stable machine-readable prefix ("ENCODING_<CODE>: ...").
 *
 * This file is pure: no window, no KeyChain state, no async.
 * It is attached to window.KeyChain.encoding for use by callers.
 */
(function initEncoding(global) {
  "use strict";

  const MAX_SAFE_LEN = 0x7fffffff; // 2^31 - 1; keeps us within Array lengths.

  // ---- Errors ----
  function encodingError(code, detail) {
    const e = new Error("ENCODING_" + code + ": " + detail);
    e.code = "ENCODING_" + code;
    return e;
  }

  // ---- Writer ----
  function createWriter() {
    const chunks = [];
    let total = 0;
    return { chunks, total };
  }

  function pushBytes(w, bytes) {
    if (!(bytes instanceof Uint8Array)) {
      throw encodingError("INVALID_ARGUMENT", "writer expects Uint8Array");
    }
    if (w.total + bytes.length > MAX_SAFE_LEN) {
      throw encodingError("LIMIT_EXCEEDED", "writer exceeded maximum length");
    }
    w.chunks.push(bytes);
    w.total += bytes.length;
  }

  function encodeUintLE(value, byteLen, fieldName) {
    // value is a JS number that must be a non-negative safe integer.
    // For u64/u128 we accept numbers up to 2^53-1 and also BigInt.
    let v;
    if (typeof value === "bigint") v = value;
    else if (typeof value === "number") {
      if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
        throw encodingError("INVALID_ARGUMENT", fieldName + " must be a non-negative integer");
      }
      if (value > Number.MAX_SAFE_INTEGER) {
        throw encodingError("INVALID_ARGUMENT",
          fieldName + " exceeds Number.MAX_SAFE_INTEGER; pass a BigInt");
      }
      v = BigInt(value);
    } else {
      throw encodingError("INVALID_ARGUMENT", fieldName + " must be number or BigInt");
    }
    if (v < 0n) throw encodingError("INVALID_ARGUMENT", fieldName + " must be non-negative");
    const limit = 1n << BigInt(byteLen * 8);
    if (v >= limit) {
      throw encodingError("INVALID_ARGUMENT", fieldName + " overflows " + byteLen + " bytes");
    }
    const out = new Uint8Array(byteLen);
    let n = v;
    for (let i = 0; i < byteLen; i++) {
      out[i] = Number(n & 0xffn);
      n >>= 8n;
    }
    return out;
  }

  function encoding_write_u8(w, v) { pushBytes(w, encodeUintLE(v, 1, "u8")); }
  function encoding_write_u32(w, v) { pushBytes(w, encodeUintLE(v, 4, "u32")); }
  function encoding_write_u64(w, v) { pushBytes(w, encodeUintLE(v, 8, "u64")); }
  function encoding_write_u128(w, v) { pushBytes(w, encodeUintLE(v, 16, "u128")); }

  function encoding_write_bytes(w, bytes) {
    if (!(bytes instanceof Uint8Array)) {
      throw encodingError("INVALID_ARGUMENT", "bytes must be Uint8Array");
    }
    encoding_write_u32(w, bytes.length);
    pushBytes(w, bytes);
  }

  function encoding_write_string(w, str) {
    if (typeof str !== "string") {
      throw encodingError("INVALID_ARGUMENT", "string must be a JS string");
    }
    const bytes = global.KeyChain.crypto_utf8_encode(str);
    encoding_write_bytes(w, bytes);
  }

  function encoding_write_list_header(w, count) {
    if (!Number.isInteger(count) || count < 0) {
      throw encodingError("INVALID_ARGUMENT", "list count must be a non-negative integer");
    }
    encoding_write_u32(w, count);
  }
  function encoding_write_map_header(w, count) {
    if (!Number.isInteger(count) || count < 0) {
      throw encodingError("INVALID_ARGUMENT", "map count must be a non-negative integer");
    }
    encoding_write_u32(w, count);
  }

  function encoding_writer_finish(w) {
    const out = new Uint8Array(w.total);
    let o = 0;
    for (const c of w.chunks) { out.set(c, o); o += c.length; }
    return out;
  }

  // ---- Reader ----
  function createReader(bytes) {
    if (!(bytes instanceof Uint8Array)) {
      throw encodingError("INVALID_ARGUMENT", "reader expects Uint8Array");
    }
    return { bytes, pos: 0 };
  }

  function need(r, n) {
    if (r.pos + n > r.bytes.length) {
      throw encodingError("TRUNCATED", "needed " + n + " bytes at offset " + r.pos);
    }
  }

  function decodeUintLE(r, byteLen, fieldName) {
    need(r, byteLen);
    let v = 0n;
    for (let i = byteLen - 1; i >= 0; i--) {
      v = (v << 8n) | BigInt(r.bytes[r.pos + i]);
    }
    r.pos += byteLen;
    // Return Number when safely representable; otherwise BigInt.
    if (v <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(v);
    return v;
  }

  function encoding_read_u8(r) { return decodeUintLE(r, 1, "u8"); }
  function encoding_read_u32(r) { return decodeUintLE(r, 4, "u32"); }
  function encoding_read_u64(r) { return decodeUintLE(r, 8, "u64"); }
  function encoding_read_u128(r) { return decodeUintLE(r, 16, "u128"); }

  function encoding_read_bytes(r, maxLen) {
    if (maxLen === undefined) maxLen = MAX_SAFE_LEN;
    const len = encoding_read_u32(r);
    if (len > maxLen) {
      throw encodingError("LIMIT_EXCEEDED",
        "bytes length " + len + " exceeds maximum " + maxLen);
    }
    need(r, len);
    const out = r.bytes.slice(r.pos, r.pos + len);
    r.pos += len;
    return out;
  }

  function encoding_read_string(r, maxLen) {
    if (maxLen === undefined) maxLen = MAX_SAFE_LEN;
    const bytes = encoding_read_bytes(r, maxLen);
    // Decode as UTF-8. TextDecoder is available in every modern browser.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  }

  function encoding_read_list_header(r, maxN) {
    if (maxN === undefined) maxN = 1e6;
    const n = encoding_read_u32(r);
    if (n > maxN) {
      throw encodingError("LIMIT_EXCEEDED", "list count " + n + " exceeds maximum " + maxN);
    }
    return n;
  }
  function encoding_read_map_header(r, maxN) {
    if (maxN === undefined) maxN = 1e6;
    const n = encoding_read_u32(r);
    if (n > maxN) {
      throw encodingError("LIMIT_EXCEEDED", "map count " + n + " exceeds maximum " + maxN);
    }
    return n;
  }

  function encoding_reader_remaining(r) { return r.bytes.length - r.pos; }

  function encoding_reader_assert_empty(r) {
    if (r.pos !== r.bytes.length) {
      throw encodingError("TRAILING_BYTES",
        (r.bytes.length - r.pos) + " trailing byte(s) after decoded value");
    }
  }

  // ---- Canonical map helper (used by future tx payloads; not used in Slice 2) ----
  // entries: array of [Uint8Array, Uint8Array] (key, value), both already-encoded.
  // Keys must be strictly increasing bytewise. The helper sorts and rejects duplicates.
  function encoding_write_canonical_map(w, entries) {
    const sorted = entries.slice().sort(function (a, b) {
      return compareBytes(a[0], b[0]);
    });
    for (let i = 1; i < sorted.length; i++) {
      if (compareBytes(sorted[i - 1][0], sorted[i][0]) === 0) {
        throw encodingError("NON_CANONICAL", "duplicate map key");
      }
    }
    encoding_write_map_header(w, sorted.length);
    for (const [k, v] of sorted) {
      pushBytes(w, k);
      pushBytes(w, v);
    }
  }

  function compareBytes(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.encoding = Object.freeze({
    createWriter,
    createReader,
    write_u8: encoding_write_u8,
    write_u32: encoding_write_u32,
    write_u64: encoding_write_u64,
    write_u128: encoding_write_u128,
    write_bytes: encoding_write_bytes,
    write_string: encoding_write_string,
    write_list_header: encoding_write_list_header,
    write_map_header: encoding_write_map_header,
    write_canonical_map: encoding_write_canonical_map,
    writer_finish: encoding_writer_finish,
    read_u8: encoding_read_u8,
    read_u32: encoding_read_u32,
    read_u64: encoding_read_u64,
    read_u128: encoding_read_u128,
    read_bytes: encoding_read_bytes,
    read_string: encoding_read_string,
    read_list_header: encoding_read_list_header,
    read_map_header: encoding_read_map_header,
    reader_remaining: encoding_reader_remaining,
    reader_assert_empty: encoding_reader_assert_empty,
    compare_bytes: compareBytes
  });
})(window);

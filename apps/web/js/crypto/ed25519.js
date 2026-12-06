/*
 * Ed25519 primitives using browser SHA-512 and BigInt curve arithmetic.
 *
 * This implementation supports the wallet feature and is not a substitute for an
 * audited, constant-time cryptography library in production.
 */
(function initEd25519(global) {
  "use strict";

  const P = (1n << 255n) - 19n;
  const L = (1n << 252n) + 27742317777372353535851937790883648493n;
  const D = mod(-121665n * inverse(121666n));
  const SQRT_M1 = pow(2n, (P - 1n) / 4n);
  const BASE = {
    x: 15112221349535400772501151409588531511454012693041857206046113283949847762202n,
    y: 46316835694926478169428394003475163141307993866256225615783033603165251855960n,
    z: 1n,
    t: mod(
      15112221349535400772501151409588531511454012693041857206046113283949847762202n *
      46316835694926478169428394003475163141307993866256225615783033603165251855960n
    )
  };
  const IDENTITY = { x: 0n, y: 1n, z: 1n, t: 0n };
  const IDENTITY_ENCODING = new Uint8Array(32);
  IDENTITY_ENCODING[0] = 1;

  function mod(value) {
    const result = value % P;
    return result < 0n ? result + P : result;
  }

  function pow(base, exponent) {
    let result = 1n;
    let value = mod(base);
    let power = exponent;
    while (power > 0n) {
      if (power & 1n) result = mod(result * value);
      value = mod(value * value);
      power >>= 1n;
    }
    return result;
  }

  function inverse(value) {
    return pow(value, P - 2n);
  }

  function readLittleEndian(bytes) {
    let value = 0n;
    for (let i = bytes.length - 1; i >= 0; i--) {
      value = (value << 8n) | BigInt(bytes[i]);
    }
    return value;
  }

  function writeLittleEndian(value, length) {
    const bytes = new Uint8Array(length);
    let remaining = value;
    for (let i = 0; i < length; i++) {
      bytes[i] = Number(remaining & 0xffn);
      remaining >>= 8n;
    }
    return bytes;
  }

  function encodeMessage(message) {
    if (typeof message === "string") {
      return global.KeyChain.crypto_utf8_encode(message);
    }
    if (message instanceof Uint8Array) return message;
    throw new Error("CRYPTO_INVALID_ARGUMENT");
  }

  function concatBytes(...parts) {
    const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }

  async function sha512(bytes) {
    if (!global.crypto || !global.crypto.subtle) {
      throw new Error("WebCrypto SHA-512 is unavailable.");
    }
    const input = bytes.slice();
    return new Uint8Array(await global.crypto.subtle.digest("SHA-512", input));
  }

  function addPoints(left, right) {
    const a = mod((left.y - left.x) * (right.y - right.x));
    const b = mod((left.y + left.x) * (right.y + right.x));
    const c = mod(2n * D * left.t * right.t);
    const d = mod(2n * left.z * right.z);
    const e = mod(b - a);
    const f = mod(d - c);
    const g = mod(d + c);
    const h = mod(b + a);
    return {
      x: mod(e * f),
      y: mod(g * h),
      z: mod(f * g),
      t: mod(e * h)
    };
  }

  function multiplyPoint(point, scalar) {
    let result = IDENTITY;
    let addend = point;
    let remaining = scalar;
    while (remaining > 0n) {
      if (remaining & 1n) result = addPoints(result, addend);
      addend = addPoints(addend, addend);
      remaining >>= 1n;
    }
    return result;
  }

  function encodePoint(point) {
    const zInverse = inverse(point.z);
    const x = mod(point.x * zInverse);
    const y = mod(point.y * zInverse);
    const encoded = writeLittleEndian(y, 32);
    encoded[31] |= Number(x & 1n) << 7;
    return encoded;
  }

  function decodePoint(encoded) {
    if (!(encoded instanceof Uint8Array) || encoded.length !== 32) return null;
    const bytes = encoded.slice();
    const sign = bytes[31] >>> 7;
    bytes[31] &= 0x7f;
    const y = readLittleEndian(bytes);
    if (y >= P) return null;

    const ySquared = mod(y * y);
    const xSquared = mod((ySquared - 1n) * inverse(D * ySquared + 1n));
    let x = pow(xSquared, (P + 3n) / 8n);
    if (mod(x * x - xSquared) !== 0n) x = mod(x * SQRT_M1);
    if (mod(x * x - xSquared) !== 0n) return null;
    if (Number(x & 1n) !== sign) x = mod(-x);
    if (x === 0n && sign !== 0) return null;
    return { x, y, z: 1n, t: mod(x * y) };
  }

  function isIdentity(point) {
    const encoded = encodePoint(point);
    for (let i = 0; i < encoded.length; i++) {
      if (encoded[i] !== IDENTITY_ENCODING[i]) return false;
    }
    return true;
  }

  function isInPrimeOrderSubgroup(point) {
    return isIdentity(multiplyPoint(point, L));
  }

  function clampScalar(hash) {
    const bytes = hash.slice(0, 32);
    bytes[0] &= 248;
    bytes[31] &= 63;
    bytes[31] |= 64;
    return readLittleEndian(bytes);
  }

  async function publicFromPrivate(privateKey) {
    if (!(privateKey instanceof Uint8Array) || privateKey.length !== 32) {
      throw new Error("CRYPTO_INVALID_KEY");
    }
    return encodePoint(multiplyPoint(BASE, clampScalar(await sha512(privateKey))));
  }

  async function keypairFromSeed(seed) {
    if (!(seed instanceof Uint8Array) || seed.length !== 32) {
      throw new Error("CRYPTO_INVALID_KEY");
    }
    const privateKey = seed.slice();
    return {
      private: privateKey,
      public: await publicFromPrivate(privateKey)
    };
  }

  async function keypairGenerate() {
    if (!global.crypto || !global.crypto.getRandomValues) {
      throw new Error("CRYPTO_RANDOM_FAILURE: no secure entropy source");
    }
    return keypairFromSeed(global.crypto.getRandomValues(new Uint8Array(32)));
  }

  async function sign(privateKey, message) {
    if (!(privateKey instanceof Uint8Array) || privateKey.length !== 32) {
      throw new Error("CRYPTO_INVALID_KEY");
    }
    const messageBytes = encodeMessage(message);
    const expanded = await sha512(privateKey);
    const scalar = clampScalar(expanded);
    const publicKey = encodePoint(multiplyPoint(BASE, scalar));
    const nonce = readLittleEndian(
      await sha512(concatBytes(expanded.slice(32), messageBytes))
    ) % L;
    const encodedR = encodePoint(multiplyPoint(BASE, nonce));
    const challenge = readLittleEndian(
      await sha512(concatBytes(encodedR, publicKey, messageBytes))
    ) % L;
    const encodedS = writeLittleEndian((nonce + challenge * scalar) % L, 32);
    return concatBytes(encodedR, encodedS);
  }

  async function verify(publicKey, message, signature) {
    if (
      !(publicKey instanceof Uint8Array) || publicKey.length !== 32 ||
      !(signature instanceof Uint8Array) || signature.length !== 64
    ) {
      return false;
    }

    let messageBytes;
    try {
      messageBytes = encodeMessage(message);
    } catch (error) {
      return false;
    }

    const encodedR = signature.slice(0, 32);
    const publicPoint = decodePoint(publicKey);
    const rPoint = decodePoint(encodedR);
    const scalarS = readLittleEndian(signature.slice(32));
    if (
      !publicPoint || !rPoint || scalarS >= L ||
      isIdentity(publicPoint) || isIdentity(rPoint) ||
      !isInPrimeOrderSubgroup(publicPoint) ||
      !isInPrimeOrderSubgroup(rPoint)
    ) {
      return false;
    }

    const challenge = readLittleEndian(
      await sha512(concatBytes(encodedR, publicKey, messageBytes))
    ) % L;
    const left = multiplyPoint(BASE, scalarS);
    const right = addPoints(rPoint, multiplyPoint(publicPoint, challenge));
    const expected = encodePoint(left);
    const actual = encodePoint(right);
    for (let i = 0; i < expected.length; i++) {
      if (expected[i] !== actual[i]) return false;
    }
    return true;
  }

  function bytesToHex(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new Error("CRYPTO_INVALID_ARGUMENT");
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {
      throw new Error("CRYPTO_INVALID_ARGUMENT");
    }
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.crypto_ed25519_keypair_generate = keypairGenerate;
  global.KeyChain.crypto_ed25519_keypair_from_seed = keypairFromSeed;
  global.KeyChain.crypto_ed25519_public_from_private = publicFromPrivate;
  global.KeyChain.crypto_ed25519_sign = sign;
  global.KeyChain.crypto_ed25519_verify = verify;
  global.KeyChain.crypto_bytes_to_hex = bytesToHex;
  global.KeyChain.crypto_hex_to_bytes = hexToBytes;
})(window);

/*
 * SHA-256 — pure JavaScript, no dependencies
 * SHA-256 is a hash function, not encryption. You cannot reverse the resulting hash to recover the original input.
 * Deterministic, synchronous. Matches NIST FIPS 180-4.
 * 
 * A pure JavaScript implementation of the SHA-256 cryptographic hashing algorithm
 * It implements SHA-256 without relying on Node.js's crypto module, browser cryptography APIs, or third-party libraries.
 * Its primary purpose is to take some input (text or bytes) and produce a deterministic, fixed-length, 256-bit hash.
 * For example:
 * 
 * Input:  hello
 * 
 * SHA-256:
 * 2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824
 * 
 *
 * Exposes on KeyChain:
 *   crypto_sha256(bytes) -> Uint8Array(32)
 *   crypto_sha256_init() -> ctx
 *   crypto_sha256_update(ctx, bytes) -> ctx
 *   crypto_sha256_final(ctx) -> Uint8Array(32)
 *   crypto_utf8_encode(str) -> Uint8Array
 */
(function initSha256(global) {
  "use strict";

  // A Uint32Array of 64 predefined constants for SHA-256
  // These constants are the first 32 bits of the fractional parts of the cube roots of the first 64 prime numbers
  // They are used in the SHA-256 compression function to introduce non-linearity and ensure a good distribution of hash values
  // The constants are derived from the mathematical properties of prime numbers and are part of the SHA-256 specification defined by NIST
  // The use of these constants helps to ensure that the hash function is resistant to certain types of cryptographic attacks, such as collision attacks
  // The constants are defined in big-endian format, which is the standard byte order used in SHA-256
  // The use of a Uint32Array allows for efficient storage and manipulation of the constants in JavaScript, as it provides a fixed-size array of 32-bit unsigned integers
  // The constants are used in the main loop of the SHA-256 algorithm, where they are combined with the message schedule and the current hash values to produce the final hash output
  // The constants are an essential part of the SHA-256 algorithm and contribute to its security and effectiveness as a cryptographic hash function
  // The constants are defined as follows:
  // K[0] = 0x428a2f98, K[1] = 0x71374491, K[2] = 0xb5c0fbcf, K[3] = 0xe9b5dba5, ...
  // The full list of constants can be found in the SHA-256 specification (FIPS PUB 180-4)
  // The constants are used in the SHA-256 compression function, which processes 512-bit blocks of the input message and updates the hash state
  // The constants are combined with the message schedule and the current hash values to produce the final hash output
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
    0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
    0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
    0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  /**
   * Performs a right rotation on a 32-bit integer i.e a 32-bit circular right rotation.
   * 
   * Consider a simplified 8-bit example:
   *    Original:  10110010
   * Rotate right by 2:
   *    Result:    10101100
   * 
   * Notice that the bits that leave the right side re-enter on the left.
   * This differs from an ordinary right shift, where bits are discarded.
   * 
   * SHA-256 uses these rotations extensively to mix information
   * 
   * @param {*} x 
   * @param {*} n 
   * @returns 
   */
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  /**
   * Encodes a string as UTF-8 bytes i.e convert text into UTF-8 bytes
   * SHA256 works on bytes, not JS strings, hence we need their byte representation
   * Uses the browser's native TextEncoder when available, otherwise it provides a fallback implementation
   * 
   * @param {*} str 
   * @returns 
   */
  function utf8Encode(str) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(str);

    // fallback implementation for environments without TextEncoder
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return new Uint8Array(out);
  }

  /**
   * Hashes input bytes in one operation
   * 
   * @param {*} bytes 
   * @returns {Uint8Array} 32-byte hash
   */
  function sha256(bytes) {
    if (typeof bytes === "string") bytes = utf8Encode(bytes);
    if (!(bytes instanceof Uint8Array)) throw new TypeError("sha256 expects Uint8Array or string");
    const len = bytes.length;
    const padded = new Uint8Array((((len + 9 + 63) >> 6) << 6));
    padded.set(bytes);
    padded[len] = 0x80;
    const dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor((len * 8) / 0x100000000), false);
    dv.setUint32(padded.length - 4, (len * 8) >>> 0, false);

    // Initialize the 8 initial hash values specified by SHA-256 - each is 32 bits long
    // The algorithm will repeatedly modify these eight values as it processes the input.
    // Think of them as the algorithm's working state.
    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const W = new Uint32Array(64);
    const view = new DataView(padded.buffer);

    for (let off = 0; off < padded.length; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3];
      let e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) outDv.setUint32(i * 4, H[i], false);
    return out;
  }

  /**
   * Creates a SHA-256 context for incremental hashing
   * @returns 
   */
  function sha256_init() {
    return {
        chunks: [],
        totalLen: 0,
    };
  }

  /**
   * Updates the SHA-256 context with new data i.e adds data to the hashing context
   * @param {*} ctx 
   * @param {*} bytes 
   * @returns 
   */
  function sha256_update(ctx, bytes) {
    if (typeof bytes === "string") bytes = utf8Encode(bytes);
    if (!(bytes instanceof Uint8Array)) throw new TypeError("update expects Uint8Array or string");
    ctx.chunks.push(bytes.slice());
    ctx.totalLen += bytes.length;
    return ctx;
  }

  /**
   * Finalizes the SHA-256 hash computation i.e produces the final hash
   * @param {*} ctx 
   * @returns 
   */
  function sha256_final(ctx) {
    const all = new Uint8Array(ctx.totalLen);
    let o = 0;
    for (const c of ctx.chunks) { all.set(c, o); o += c.length; }
    return sha256(all);
  }

  global.KeyChain = global.KeyChain || {};
  global.KeyChain.crypto_sha256 = sha256;
  // Expose the init, update and final functions for incremental hashing
  global.KeyChain.crypto_sha256_init = sha256_init;
  global.KeyChain.crypto_sha256_update = sha256_update;
  global.KeyChain.crypto_sha256_final = sha256_final;
  global.KeyChain.crypto_utf8_encode = utf8Encode;
})(window);

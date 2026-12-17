const crypto = require("crypto");

/**
 * Fast bit-array Bloom Filter using Kirsch-Mitzenmacher double hashing over SHA-256.
 * Used as the O(1) first-pass negative filter in Mode M4 before exact map lookup.
 */
class BloomFilter {
  /**
   * @param {number} sizeBits - Total number of bits in the filter (default 65536 = 8 KB)
   * @param {number} numHashes - Number of hash functions k (default 5)
   */
  constructor(sizeBits = 65536, numHashes = 5) {
    if (sizeBits < 64) throw new Error("BloomFilter sizeBits must be >= 64");
    if (numHashes < 1) throw new Error("BloomFilter numHashes must be >= 1");
    this.sizeBits = sizeBits;
    this.numHashes = numHashes;
    this.bytes = new Uint8Array(Math.ceil(sizeBits / 8));
    this.insertedCount = 0;
  }

  _hashIndices(item) {
    const key = typeof item === "string" ? item.toLowerCase() : String(item);
    const digest = crypto.createHash("sha256").update(key).digest();
    const h1 = digest.readUInt32BE(0);
    const h2 = digest.readUInt32BE(4) | 1; // odd step to guarantee full period
    const indices = new Array(this.numHashes);
    for (let i = 0; i < this.numHashes; i++) {
      indices[i] = ((h1 + i * h2) >>> 0) % this.sizeBits;
    }
    return indices;
  }

  add(item) {
    const indices = this._hashIndices(item);
    for (let i = 0; i < indices.length; i++) {
      const bit = indices[i];
      this.bytes[bit >> 3] |= 1 << (bit & 7);
    }
    this.insertedCount += 1;
  }

  mightContain(item) {
    const indices = this._hashIndices(item);
    for (let i = 0; i < indices.length; i++) {
      const bit = indices[i];
      if ((this.bytes[bit >> 3] & (1 << (bit & 7))) === 0) {
        return false;
      }
    }
    return true;
  }

  clear() {
    this.bytes.fill(0);
    this.insertedCount = 0;
  }

  /**
   * Rebuilds the Bloom Filter from a collection of active keys (e.g., after cleanupExpired).
   */
  rebuild(keys) {
    this.clear();
    for (const k of keys) {
      this.add(k);
    }
  }

  getStats() {
    const m = this.sizeBits;
    const k = this.numHashes;
    const n = this.insertedCount;
    const estFpr = Math.pow(1 - Math.exp((-k * n) / m), k);
    return {
      sizeBits: m,
      memoryBytes: this.bytes.byteLength,
      numHashes: k,
      insertedCount: n,
      estimatedFpr: Number(estFpr.toFixed(6)),
    };
  }
}

module.exports = { BloomFilter };

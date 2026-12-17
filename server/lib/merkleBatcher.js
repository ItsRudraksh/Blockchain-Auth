const { ethers } = require("ethers");
const { buildMerkleTree, getMerkleProof } = require("./merkle");

/**
 * Periodic Merkle Root Batcher for Mode M4.
 * On /login, tokens are enqueued in memory (0 ms blockchain wait).
 * Periodically (by batchSize or flushIntervalMs), buffered token hashes are
 * bundled into a Merkle root and anchored on-chain via storeMerkleRoot() (write-once).
 */
class MerkleBatcher {
  constructor({
    signerPool,
    tenantId,
    batchSize = 50,
    flushIntervalMs = 200,
    enabled = true,
  }) {
    this.signerPool = signerPool;
    this.tenantId = tenantId;
    this.batchSize = batchSize;
    this.flushIntervalMs = flushIntervalMs;
    this.enabled = enabled;

    this.pendingLeaves = [];
    this.batchSeq = 0;
    this.anchoredBatches = new Map(); // batchId -> { root, tree, txHash, gasUsed }
    this.tokenToBatch = new Map(); // tokenHash -> batchId
    this.totalGasUsed = 0n;
    this.timer = null;
    this.flushing = false;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.pendingLeaves.length > 0 && !this.flushing) {
        this.flush().catch(() => {});
      }
    }, this.flushIntervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Enqueues a newly issued token hash (0 ms blocking in M4 when enabled).
   * If Merkle batching is toggled OFF (ablation study), anchors immediately as a 1-leaf root.
   */
  async enqueueToken(tokenHash) {
    const normalized = ethers.zeroPadValue(tokenHash, 32).toLowerCase();
    if (!this.enabled) {
      // Ablation mode: Merkle batching OFF -> anchor every single token individually
      this.pendingLeaves.push(normalized);
      return await this.flush();
    }

    this.pendingLeaves.push(normalized);
    if (this.pendingLeaves.length >= this.batchSize) {
      // Trigger async flush without blocking login response
      this.flush().catch(() => {});
    }
    return { queued: true, pendingCount: this.pendingLeaves.length };
  }

  async flush() {
    if (this._flushPromise) {
      return await this._flushPromise;
    }
    if (this.pendingLeaves.length === 0) return null;
    this.flushing = true;
    this._flushPromise = (async () => {
    try {
      const leaves = this.pendingLeaves.splice(0, this.batchSize);
      const tree = buildMerkleTree(leaves);
      this.batchSeq += 1;
      const batchId = ethers.keccak256(
        ethers.toUtf8Bytes(`batch:${this.tenantId}:${this.batchSeq}:${Date.now()}:${Math.random()}`)
      );

      const receipt = await this.signerPool.execute(async (contract) => {
        const tx = await contract.storeMerkleRoot(
          this.tenantId,
          batchId,
          tree.root,
          leaves.length
        );
        return await tx.wait();
      });

      const gasUsed = BigInt(receipt.gasUsed);
      this.totalGasUsed += gasUsed;

      this.anchoredBatches.set(batchId, {
        batchId,
        root: tree.root,
        tree,
        leafCount: leaves.length,
        txHash: receipt.hash,
        gasUsed: Number(gasUsed),
      });
      for (const leaf of leaves) {
        this.tokenToBatch.set(leaf, batchId);
      }

      return {
        batchId,
        root: tree.root,
        leafCount: leaves.length,
        gasUsed: Number(gasUsed),
      };
    } finally {
      this.flushing = false;
      this._flushPromise = null;
    }
    })();
    return await this._flushPromise;
  }

  async flushAll() {
    const results = [];
    while (this.pendingLeaves.length > 0) {
      const r = await this.flush();
      if (r) results.push(r);
    }
    return results;
  }

  getProofForToken(tokenHash) {
    const normalized = ethers.zeroPadValue(tokenHash, 32).toLowerCase();
    const batchId = this.tokenToBatch.get(normalized);
    if (!batchId) return null;
    const batch = this.anchoredBatches.get(batchId);
    return {
      batchId,
      root: batch.root,
      proof: getMerkleProof(batch.tree, normalized),
    };
  }

  getStats() {
    return {
      anchoredBatchCount: this.anchoredBatches.size,
      anchoredTokenCount: this.tokenToBatch.size,
      pendingCount: this.pendingLeaves.length,
      totalGasUsed: Number(this.totalGasUsed),
    };
  }
}

module.exports = { MerkleBatcher };

/**
 * Multi-signer parallel transaction dispatcher for Mode M4.
 * Manages K authorized signer accounts with per-signer serialized nonce queues
 * so multiple batchRevoke / storeMerkleRoot transactions execute concurrently
 * without Ethereum sequential-nonce collisions.
 */
class SignerPool {
  /**
   * @param {import('ethers').Signer[]} signers - Array of authorized ethers Signers
   * @param {import('ethers').Contract} baseContract - RevocationRegistry contract instance
   */
  constructor(signers, baseContract) {
    if (!signers || signers.length === 0) {
      throw new Error("SignerPool requires at least one signer");
    }
    this.allSigners = signers;
    this.baseContract = baseContract;
    this.activeCount = signers.length;
    this.cursor = 0;
    this.queues = signers.map(() => Promise.resolve());
    this.txCounts = signers.map(() => 0);
  }

  setActiveSignerCount(count) {
    const clamped = Math.max(1, Math.min(count, this.allSigners.length));
    this.activeCount = clamped;
  }

  /**
   * Dispatches a contract call on the next available signer in round-robin order.
   * Per-signer calls are serialized via that signer's promise chain while different
   * signers execute concurrently in parallel.
   */
  execute(fn) {
    const idx = this.cursor % this.activeCount;
    this.cursor = (this.cursor + 1) % this.activeCount;

    const signer = this.allSigners[idx];
    const contractWithSigner = this.baseContract.connect(signer);

    const run = this.queues[idx].then(async () => {
      this.txCounts[idx] += 1;
      return await fn(contractWithSigner, signer, idx);
    });

    // Keep queue alive even if a single tx reverts
    this.queues[idx] = run.catch(() => {});
    return run;
  }

  getStats() {
    return {
      totalSigners: this.allSigners.length,
      activeSigners: this.activeCount,
      txCountsPerSigner: this.txCounts.slice(0, this.activeCount),
    };
  }
}

module.exports = { SignerPool };

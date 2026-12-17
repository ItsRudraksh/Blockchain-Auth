const assert = require("assert");
const { ethers } = require("ethers");
const ganache = require("ganache");
const { buildMerkleTree, getMerkleProof, verifyMerkleProofLocal } = require("../server/lib/merkle");
const { BloomFilter } = require("../server/lib/bloomFilter");
const { EventSyncedCache } = require("../server/lib/revocationCache");
const RevocationRegistryArtifact = require("../server/RevocationRegistry.json");

describe("Off-Chain Primitives: Merkle Proofs, Bloom Filter & Cache Resync", function () {
  this.timeout(30000);

  describe("1. Merkle Tree & Proof Verification", () => {
    for (const count of [1, 2, 5, 16, 37, 100]) {
      it(`builds and verifies all proofs for ${count} leaf/leaves`, () => {
        const leaves = Array.from({ length: count }, (_, i) => ethers.id(`leaf-${count}-${i}`));
        const tree = buildMerkleTree(leaves);

        for (let i = 0; i < leaves.length; i++) {
          const proof = getMerkleProof(tree, leaves[i]);
          assert.strictEqual(verifyMerkleProofLocal(tree.root, leaves[i], proof), true);
        }

        // Tampered leaf must fail
        const badProof = getMerkleProof(tree, leaves[0]);
        assert.strictEqual(
          verifyMerkleProofLocal(tree.root, ethers.id("non-existent-leaf"), badProof),
          false
        );
      });
    }
  });

  describe("2. Bloom Filter (Zero False Negatives & Bounded FPR)", () => {
    it("guarantees 0% false negatives and low false-positive rate", () => {
      const bf = new BloomFilter(32768, 5);
      const inserted = Array.from({ length: 1000 }, (_, i) => ethers.id(`revoked-${i}`));
      for (const k of inserted) bf.add(k);

      // 0% false negatives
      for (const k of inserted) {
        assert.strictEqual(bf.mightContain(k), true);
      }

      // Measure empirical FPR on 2,000 unseen keys
      let falsePositives = 0;
      for (let i = 0; i < 2000; i++) {
        if (bf.mightContain(ethers.id(`unseen-${i}`))) falsePositives++;
      }
      const fpr = falsePositives / 2000;
      assert.ok(fpr < 0.05, `Expected empirical FPR < 5%, got ${(fpr * 100).toFixed(2)}%`);

      // Rebuild clears old keys
      bf.rebuild([inserted[0]]);
      assert.strictEqual(bf.mightContain(inserted[0]), true);
      assert.strictEqual(bf.insertedCount, 1);
    });
  });

  describe("3. Event-Synced Cache Resyncing & Fail-Closed Recovery", () => {
    let ganacheProvider, provider, deployer, revRegistry;
    const TENANT_ID = ethers.id("resync-tenant");

    before(async () => {
      ganacheProvider = ganache.provider({
        logging: { quiet: true },
        chain: { chainId: 31337, hardfork: "london" },
        wallet: { totalAccounts: 4, defaultBalance: 1000 },
        miner: { blockGasLimit: 30_000_000 },
      });
      provider = new ethers.BrowserProvider(ganacheProvider);
      deployer = await provider.getSigner(0);
      const factory = new ethers.ContractFactory(
        RevocationRegistryArtifact.abi,
        RevocationRegistryArtifact.bytecode,
        deployer
      );
      revRegistry = await factory.deploy();
      await revRegistry.waitForDeployment();
    });

    after(async () => {
      if (ganacheProvider && ganacheProvider.disconnect) {
        await ganacheProvider.disconnect();
      }
    });

    it("catches all missed revocations after listener kill/restart and fails closed while dead", async () => {
      const cache = new EventSyncedCache({
        mode: "M4",
        provider,
        revocationRegistry: revRegistry,
        tenantId: TENANT_ID,
        useBloomFilter: true,
        useLocalCache: true,
        pollIntervalMs: 50,
      });

      await cache.syncOnce();
      assert.strictEqual(cache.isHealthy(), true);

      // Kill event listener
      cache.killListener();
      assert.strictEqual(cache.isHealthy(), false);

      // Revoke 20 tokens on-chain while listener is dead
      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;
      const missedHashes = Array.from({ length: 20 }, (_, i) => ethers.id(`missed-rev-${i}`));
      await (
        await revRegistry.batchRevoke(
          TENANT_ID,
          missedHashes,
          missedHashes.map(() => exp)
        )
      ).wait();

      // While listener is dead in fail_closed_503 mode, check must throw 503 (never accept revoked token!)
      await assert.rejects(
        async () => {
          await cache.isTokenRevokedM4(missedHashes[0], { degradedBehavior: "fail_closed_503" });
        },
        (err) => err.statusCode === 503
      );

      // Restart listener & resync
      const recoveryMs = await cache.restartListener();
      assert.ok(recoveryMs >= 0);
      assert.strictEqual(cache.isHealthy(), true);

      // All 20 missed revocations are now immediately caught in Bloom + Exact Map
      for (const h of missedHashes) {
        const revoked = await cache.isTokenRevokedM4(h, { degradedBehavior: "fail_closed_503" });
        assert.strictEqual(revoked, true);
      }

      // Non-revoked token returns false
      const cleanToken = ethers.id("clean-active-token");
      assert.strictEqual(
        await cache.isTokenRevokedM4(cleanToken, { degradedBehavior: "fail_closed_503" }),
        false
      );

      cache.stop();
    });
  });
});

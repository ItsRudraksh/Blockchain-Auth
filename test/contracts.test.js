const assert = require("assert");
const { ethers } = require("ethers");
const ganache = require("ganache");
const TokenRegistryV2Artifact = require("../server/TokenRegistryV2.json");
const RevocationRegistryArtifact = require("../server/RevocationRegistry.json");
const { buildMerkleTree, getMerkleProof } = require("../server/lib/merkle");

describe("Smart Contracts: TokenRegistryV2 & RevocationRegistry", function () {
  this.timeout(30000);

  let ganacheProvider;
  let provider;
  let superAdmin, tenantAdminA, signerA1, signerA2, signerB, outsider;
  let tokenRegistry, revRegistry;

  const TENANT_A = ethers.id("tenant-alpha");
  const TENANT_B = ethers.id("tenant-beta");

  before(async () => {
    ganacheProvider = ganache.provider({
      logging: { quiet: true },
      chain: { chainId: 31337, hardfork: "london" },
      wallet: { totalAccounts: 10, defaultBalance: 1000 },
      miner: { blockGasLimit: 30_000_000 },
    });
    provider = new ethers.BrowserProvider(ganacheProvider);
    [superAdmin, tenantAdminA, signerA1, signerA2, signerB, outsider] =
      await Promise.all([0, 1, 2, 3, 4, 5].map((i) => provider.getSigner(i)));

    const tFactory = new ethers.ContractFactory(
      TokenRegistryV2Artifact.abi,
      TokenRegistryV2Artifact.bytecode,
      superAdmin
    );
    tokenRegistry = await tFactory.deploy();
    await tokenRegistry.waitForDeployment();

    const rFactory = new ethers.ContractFactory(
      RevocationRegistryArtifact.abi,
      RevocationRegistryArtifact.bytecode,
      superAdmin
    );
    revRegistry = await rFactory.deploy();
    await revRegistry.waitForDeployment();
  });

  after(async () => {
    if (ganacheProvider && ganacheProvider.disconnect) {
      await ganacheProvider.disconnect();
    }
  });

  describe("1. Existing Whitelist Contract (TokenRegistryV2)", () => {
    it("registers, validates, and removes tokens and enforces onlyAuthServer", async () => {
      const tHash = ethers.id("jwt-whitelist-1");
      const uHash = ethers.id("U100@DOM1");
      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;

      await (await tokenRegistry.registerToken(tHash, uHash, exp)).wait();
      assert.strictEqual(await tokenRegistry.validateToken(tHash, uHash), true);

      // Outsider cannot remove
      await assert.rejects(
        async () => {
          await (await tokenRegistry.connect(outsider).removeToken(tHash)).wait();
        },
        /Unauthorized|CALL_EXCEPTION|reverted/
      );

      await (await tokenRegistry.removeToken(tHash)).wait();
      assert.strictEqual(await tokenRegistry.validateToken(tHash, uHash), false);
    });

    it("supports O(1) revokeAllUserSessions", async () => {
      const uHash = ethers.id("U200@DOM1");
      const t1 = ethers.id("jwt-u200-1");
      const t2 = ethers.id("jwt-u200-2");
      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;

      await (await tokenRegistry.batchRegisterTokens([t1, t2], [uHash, uHash], [exp, exp])).wait();
      assert.strictEqual(await tokenRegistry.validateToken(t1, uHash), true);
      assert.strictEqual(await tokenRegistry.validateToken(t2, uHash), true);

      await (await tokenRegistry.revokeAllUserSessions(uHash)).wait();
      assert.strictEqual(await tokenRegistry.validateToken(t1, uHash), false);
      assert.strictEqual(await tokenRegistry.validateToken(t2, uHash), false);
    });
  });

  describe("2. Scalability Contract (RevocationRegistry)", () => {
    it("enforces tenant-level permissions and multi-signer isolation", async () => {
      await (await revRegistry.setTenantAdmin(TENANT_A, await tenantAdminA.getAddress(), true)).wait();
      await (
        await revRegistry
          .connect(tenantAdminA)
          .grantTenantSignersBatch(TENANT_A, [await signerA1.getAddress(), await signerA2.getAddress()])
      ).wait();
      await (await revRegistry.grantTenantSigner(TENANT_B, await signerB.getAddress())).wait();

      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;
      const tHash = ethers.id("jwt-tenant-isolation-1");

      // Signer A1 cannot revoke inside Tenant B
      await assert.rejects(
        async () => {
          await (await revRegistry.connect(signerA1).revokeToken(TENANT_B, tHash, exp)).wait();
        },
        /Unauthorized|CALL_EXCEPTION|reverted/
      );

      // Outsider cannot revoke inside Tenant A
      await assert.rejects(
        async () => {
          await (await revRegistry.connect(outsider).revokeToken(TENANT_A, tHash, exp)).wait();
        },
        /Unauthorized|CALL_EXCEPTION|reverted/
      );

      // Signer A1 CAN revoke inside Tenant A
      await (await revRegistry.connect(signerA1).revokeToken(TENANT_A, tHash, exp)).wait();
      assert.strictEqual(await revRegistry.isRevoked(TENANT_A, tHash), true);
      assert.strictEqual(await revRegistry.isRevoked(TENANT_B, tHash), false);
    });

    it("supports batchRevoke and tracks activeRevocationCount", async () => {
      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;
      const hashes = [0, 1, 2, 3, 4].map((i) => ethers.id(`batch-rev-${i}`));
      const expiries = hashes.map(() => exp);

      const beforeCount = Number(await revRegistry.activeRevocationCount(TENANT_A));
      await (await revRegistry.connect(signerA2).batchRevoke(TENANT_A, hashes, expiries)).wait();
      const afterCount = Number(await revRegistry.activeRevocationCount(TENANT_A));

      assert.strictEqual(afterCount - beforeCount, 5);
      for (const h of hashes) {
        assert.strictEqual(await revRegistry.isRevoked(TENANT_A, h), true);
      }
    });

    it("deletes expired revocations via cleanupExpired while preserving active ones", async () => {
      const block = await provider.getBlock("latest");
      const now = Number(block.timestamp);
      const shortHash1 = ethers.id("expiring-soon-1");
      const shortHash2 = ethers.id("expiring-soon-2");
      const longHash = ethers.id("long-lived-1");

      await (
        await revRegistry
          .connect(signerA1)
          .batchRevoke(TENANT_A, [shortHash1, shortHash2, longHash], [now + 10, now + 10, now + 3600])
      ).wait();

      // Advance EVM block time by 30 seconds
      await provider.send("evm_increaseTime", [30]);
      await provider.send("evm_mine", []);

      assert.strictEqual(await revRegistry.isRevoked(TENANT_A, shortHash1), false);
      assert.strictEqual(await revRegistry.isRevoked(TENANT_A, longHash), true);

      const beforeActive = Number(await revRegistry.activeRevocationCount(TENANT_A));
      await (
        await revRegistry
          .connect(signerA1)
          .cleanupExpired(TENANT_A, [shortHash1, shortHash2, longHash])
      ).wait();
      const afterActive = Number(await revRegistry.activeRevocationCount(TENANT_A));

      assert.strictEqual(beforeActive - afterActive, 2);
      assert.strictEqual(Number(await revRegistry.getRevocationExpiry(TENANT_A, shortHash1)), 0);
      assert.strictEqual(Number(await revRegistry.getRevocationExpiry(TENANT_A, shortHash2)), 0);
      assert.ok(Number(await revRegistry.getRevocationExpiry(TENANT_A, longHash)) > 0);
    });

    it("enforces write-once storeMerkleRoot and verifies on-chain Merkle proofs", async () => {
      const leaves = Array.from({ length: 7 }, (_, i) => ethers.id(`issued-jwt-${i}`));
      const tree = buildMerkleTree(leaves);
      const batchId = ethers.id("batch-001");

      await (
        await revRegistry.connect(signerA1).storeMerkleRoot(TENANT_A, batchId, tree.root, leaves.length)
      ).wait();

      // Write-once enforcement: duplicate batchId must revert
      await assert.rejects(
        async () => {
          await (
            await revRegistry.connect(signerA1).storeMerkleRoot(TENANT_A, batchId, tree.root, leaves.length)
          ).wait();
        },
        /write-once|CALL_EXCEPTION|reverted/
      );

      // Verify every leaf on-chain
      for (const leaf of leaves) {
        const proof = getMerkleProof(tree, leaf);
        const valid = await revRegistry.verifyMerkleProof(TENANT_A, batchId, leaf, proof);
        assert.strictEqual(valid, true);
      }

      // Tampered leaf must fail
      const fakeLeaf = ethers.id("forged-jwt");
      const proof0 = getMerkleProof(tree, leaves[0]);
      assert.strictEqual(
        await revRegistry.verifyMerkleProof(TENANT_A, batchId, fakeLeaf, proof0),
        false
      );
      // Wrong tenant must fail
      assert.strictEqual(
        await revRegistry.verifyMerkleProof(TENANT_B, batchId, leaves[0], proof0),
        false
      );
    });

    it("enforces emergency pause and unpause", async () => {
      await (await revRegistry.connect(superAdmin).pause()).wait();
      assert.strictEqual(await revRegistry.paused(), true);

      const block = await provider.getBlock("latest");
      const exp = Number(block.timestamp) + 600;

      await assert.rejects(
        async () => {
          await (await revRegistry.connect(signerA1).revokeToken(TENANT_A, ethers.id("paused-tx"), exp)).wait();
        },
        /paused|CALL_EXCEPTION|reverted/
      );

      await (await revRegistry.connect(superAdmin).unpause()).wait();
      assert.strictEqual(await revRegistry.paused(), false);

      // Resumes normally
      await (await revRegistry.connect(signerA1).revokeToken(TENANT_A, ethers.id("unpaused-tx"), exp)).wait();
      assert.strictEqual(await revRegistry.isRevoked(TENANT_A, ethers.id("unpaused-tx")), true);
    });
  });
});

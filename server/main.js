require("dotenv").config();
const { ethers } = require("ethers");
const ganache = require("ganache");
const { createAuthApp, DEFAULT_TENANT_ID } = require("./app");
const TokenRegistryV2Artifact = require("./TokenRegistryV2.json");
const RevocationRegistryArtifact = require("./RevocationRegistry.json");

async function startStandaloneServer() {
  const mode = (process.env.AUTH_MODE || "M4").toUpperCase();
  const port = Number(process.env.PORT || 3000);

  let provider;
  let signers = [];

  if (process.env.RPC_URL) {
    provider = new ethers.JsonRpcProvider(process.env.RPC_URL);
    const keyList = (process.env.SIGNER_PRIVATE_KEYS || process.env.PRIVATE_KEY || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    signers = keyList.map((pk) => new ethers.Wallet(pk, provider));
  } else {
    // 100% local zero-config embedded Ganache EVM with 8 pre-funded signer accounts
    const ganacheProvider = ganache.provider({
      logging: { quiet: true },
      chain: { chainId: 31337, hardfork: "london" },
      wallet: { totalAccounts: 8, defaultBalance: 1000 },
      miner: { blockGasLimit: 30_000_000 },
    });
    provider = new ethers.BrowserProvider(ganacheProvider);
    provider.pollingInterval = 25;
    for (let i = 0; i < 8; i++) {
      signers.push(await provider.getSigner(i));
    }
  }

  const deployer = signers[0];

  const tokenFactory = new ethers.ContractFactory(
    TokenRegistryV2Artifact.abi,
    TokenRegistryV2Artifact.bytecode,
    deployer
  );
  const tokenRegistry = await tokenFactory.deploy();
  await tokenRegistry.waitForDeployment();

  const revFactory = new ethers.ContractFactory(
    RevocationRegistryArtifact.abi,
    RevocationRegistryArtifact.bytecode,
    deployer
  );
  const revocationRegistry = await revFactory.deploy();
  await revocationRegistry.waitForDeployment();

  // Authorize all signer accounts for the default tenant
  const signerAddresses = await Promise.all(signers.map((s) => s.getAddress()));
  const tx = await revocationRegistry.grantTenantSignersBatch(DEFAULT_TENANT_ID, signerAddresses);
  await tx.wait();

  const instance = createAuthApp({
    mode,
    provider,
    tokenRegistry,
    revocationRegistry,
    signers,
    tenantId: DEFAULT_TENANT_ID,
    degradedBehavior: process.env.DEGRADED_BEHAVIOR || "fail_closed_503",
    useMerkleBatching: process.env.USE_MERKLE_BATCHING !== "false",
    useBloomFilter: process.env.USE_BLOOM_FILTER !== "false",
    useLocalCache: process.env.USE_LOCAL_CACHE !== "false",
    useMultiSigner: process.env.USE_MULTI_SIGNER !== "false",
  });

  await instance.startBackgroundWorkers();

  instance.app.listen(port, () => {
    console.log(`[BD-DLAS v3.0] Listening on http://localhost:${port} | Mode=${mode}`);
    console.log(`  TokenRegistryV2:    ${tokenRegistry.target}`);
    console.log(`  RevocationRegistry: ${revocationRegistry.target}`);
    console.log(`  Authorized Signers: ${signerAddresses.length}`);
  });
}

if (require.main === module) {
  startStandaloneServer().catch((err) => {
    console.error("Failed to start BD-DLAS v3.0 server:", err);
    process.exit(1);
  });
}

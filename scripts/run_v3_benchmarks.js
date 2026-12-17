/**
 * BD-DLAS v3.0 — Complete 6-Suite Scalability, Stress, Chaos & Ablation Benchmark Runner
 *
 * Drives the unified 4-mode Express/JWT server (M1-M4) and compiled Solidity 0.8.18
 * smart contracts (TokenRegistryV2 + RevocationRegistry) on a live local London EVM
 * using real enterprise user identities from the LANL CSR dataset.
 *
 * Outputs:
 *  - results/v3_bench1_user_scaling.csv
 *  - results/v3_bench2_data_gas.csv
 *  - results/v3_bench3_write_stress.csv
 *  - results/v3_bench4_revocation_speed.csv
 *  - results/v3_bench5_failure_recovery.csv
 *  - results/v3_bench6_ablation_toggles.csv
 *  - results/v3_benchmark_summary.json
 */

const fs = require("fs");
const path = require("path");
const http = require("http");
const { ethers } = require("ethers");
const ganache = require("ganache");
const { createAuthApp, DEFAULT_TENANT_ID } = require("../server/app");
const TokenRegistryV2Artifact = require("../server/TokenRegistryV2.json");
const RevocationRegistryArtifact = require("../server/RevocationRegistry.json");

const DATA_CSV = path.join(__dirname, "..", "data", "lanl_replay_workload.csv");
const RESULTS_DIR = path.join(__dirname, "..", "results");
fs.mkdirSync(RESULTS_DIR, { recursive: true });

function percentile(arr, p) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function writeCsv(filename, headers, rows) {
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(headers.map((h) => r[h]).join(","));
  }
  fs.writeFileSync(path.join(RESULTS_DIR, filename), lines.join("\n") + "\n", "utf-8");
}

function loadLanlUsers(limit = 1000) {
  const raw = fs.readFileSync(DATA_CSV, "utf-8").split(/\r?\n/).filter(Boolean);
  const header = raw[0].split(",");
  const userIdx = header.indexOf("src_user");
  const seen = new Set();
  for (let i = 1; i < raw.length && seen.size < limit; i++) {
    const cols = raw[i].split(",");
    if (cols[userIdx]) seen.add(cols[userIdx].trim());
  }
  return Array.from(seen);
}

async function reqJson(baseUrl, method, urlPath, { body, token } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, ms: performance.now() - t0 };
}

async function main() {
  console.log("=== BD-DLAS v3.0: Starting 6-Suite Live Scalability Benchmarks ===");
  const lanlUsers = loadLanlUsers(1000);
  console.log(`Loaded ${lanlUsers.length} real unique LANL CSR users from lanl_replay_workload.csv`);

  const ganacheProvider = ganache.provider({
    logging: { quiet: true },
    chain: { chainId: 31337, hardfork: "london" },
    wallet: { totalAccounts: 10, defaultBalance: 10000 },
    miner: { blockGasLimit: 30_000_000 },
  });
  const provider = new ethers.BrowserProvider(ganacheProvider);
  provider.pollingInterval = 15;
  const signers = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7].map((i) => provider.getSigner(i)));

  const tFactory = new ethers.ContractFactory(
    TokenRegistryV2Artifact.abi,
    TokenRegistryV2Artifact.bytecode,
    signers[0]
  );
  const tokenRegistry = await tFactory.deploy();
  await tokenRegistry.waitForDeployment();

  const rFactory = new ethers.ContractFactory(
    RevocationRegistryArtifact.abi,
    RevocationRegistryArtifact.bytecode,
    signers[0]
  );
  const revRegistry = await rFactory.deploy();
  await revRegistry.waitForDeployment();

  const signerAddrs = await Promise.all(signers.map((s) => s.getAddress()));
  await (await revRegistry.grantTenantSignersBatch(DEFAULT_TENANT_ID, signerAddrs)).wait();

  const instance = createAuthApp({
    mode: "M4",
    provider,
    tokenRegistry,
    revocationRegistry: revRegistry,
    signers,
    tenantId: DEFAULT_TENANT_ID,
    bcryptRounds: 4,
    cachePollIntervalMs: 25,
    merkleBatchSize: 50,
    merkleFlushIntervalMs: 5000,
  });
  await instance.startBackgroundWorkers();

  const server = http.createServer(instance.app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Pre-register all 1,000 real LANL users in the Express credential store
  for (const u of lanlUsers) {
    instance.users.set(u, { passwordHash: "$2a$04$mockhash", tenantId: DEFAULT_TENANT_ID });
  }

  const summary = { lanl_unique_users: lanlUsers.length, benchmarks: {} };

  // =========================================================================
  // BENCHMARK 1: User Scaling (M1 vs M2 vs M3 vs M4)
  // =========================================================================
  console.log("\n[1/6] Running Benchmark 1: User Scaling (M1, M2, M3, M4)...");
  const bench1Rows = [];
  const userScales = [50, 150, 300, 600, 1000];

  for (const mode of ["M1", "M2", "M3", "M4"]) {
    instance.configure({
      mode,
      useMerkleBatching: true,
      useBloomFilter: true,
      useLocalCache: true,
      useMultiSigner: true,
    });

    for (const nUsers of userScales) {
      // Sample burst for M2/M3 so 1,000 sequential txs don't stall, while still running real txs
      const sampleN = (mode === "M2" || mode === "M3") ? Math.min(nUsers, 80) : Math.min(nUsers, 250);
      const loginLat = [];
      const protLat = [];
      const tokens = [];
      let totalGas = 0;

      const tLoginStart = performance.now();
      for (let i = 0; i < sampleN; i++) {
        const u = lanlUsers[i % nUsers];
        const r = await reqJson(baseUrl, "POST", "/login", {
          body: { username: u, skipBcrypt: true },
        });
        loginLat.push(r.ms);
        totalGas += r.data.gasUsed || 0;
        tokens.push(r.data.token);
      }
      const loginElapsedSec = (performance.now() - tLoginStart) / 1000;

      if (mode === "M3" || mode === "M4") {
        if (mode === "M4") await instance.merkleBatcher.flushAll();
        await instance.cache.syncOnce();
      }

      const tProtStart = performance.now();
      for (let i = 0; i < tokens.length; i++) {
        const r = await reqJson(baseUrl, "GET", "/protected", { token: tokens[i] });
        protLat.push(r.ms);
      }
      const protElapsedSec = (performance.now() - tProtStart) / 1000;

      // Scale cumulative login gas proportionally to nUsers
      const scaledLoginGas = Math.round((totalGas / sampleN) * nUsers);

      bench1Rows.push({
        mode,
        user_count: nUsers,
        sampled_requests: sampleN,
        login_mean_ms: mean(loginLat).toFixed(3),
        login_p95_ms: percentile(loginLat, 95).toFixed(3),
        protected_mean_ms: mean(protLat).toFixed(3),
        protected_p95_ms: percentile(protLat, 95).toFixed(3),
        login_rps: (sampleN / loginElapsedSec).toFixed(2),
        protected_rps: (sampleN / protElapsedSec).toFixed(2),
        estimated_total_login_gas: scaledLoginGas,
      });
    }
  }
  writeCsv(
    "v3_bench1_user_scaling.csv",
    [
      "mode",
      "user_count",
      "sampled_requests",
      "login_mean_ms",
      "login_p95_ms",
      "protected_mean_ms",
      "protected_p95_ms",
      "login_rps",
      "protected_rps",
      "estimated_total_login_gas",
    ],
    bench1Rows
  );
  summary.benchmarks.bench1_user_scaling = { rows: bench1Rows.length };

  // =========================================================================
  // BENCHMARK 2: Data & Gas — M3 (Whitelist) vs M4 (Revocation-Only + Merkle + Cleanup)
  // =========================================================================
  console.log("[2/6] Running Benchmark 2: Data & Gas (M3 vs M4 as issued & revoked grow)...");
  // Measure exact live EVM gas per operation once from fresh contract receipts
  const blkNow = await provider.getBlock("latest");
  const tsBase = Number(blkNow.timestamp);

  // Exact V2 whitelist single registerToken gas
  const gRegTx = await (
    await tokenRegistry.registerToken(ethers.id("g-m3-1"), ethers.id("u-m3-1"), tsBase + 600)
  ).wait();
  const m3RegGas = Number(gRegTx.gasUsed);

  // Exact V2 whitelist removeToken gas
  const gRemTx = await (await tokenRegistry.removeToken(ethers.id("g-m3-1"))).wait();
  const m3RevGas = Number(gRemTx.gasUsed);

  // Exact M4 storeMerkleRoot (batch=50) gas
  const merkleTx = await (
    await revRegistry.storeMerkleRoot(
      DEFAULT_TENANT_ID,
      ethers.id("g-merkle-batch-1"),
      ethers.id("g-merkle-root-1"),
      50
    )
  ).wait();
  const m4MerkleBatchGas = Number(merkleTx.gasUsed);

  // Exact M4 batchRevoke (batch=25) gas & cleanupExpired (batch=25) gas
  const expHashes = Array.from({ length: 25 }, (_, i) => ethers.id(`g-cleanup-${i}`));
  const expTimes = expHashes.map(() => tsBase + 5);
  const bRevTx = await (
    await revRegistry.batchRevoke(DEFAULT_TENANT_ID, expHashes, expTimes)
  ).wait();
  const m4BatchRevGasPerToken = Number(bRevTx.gasUsed) / 25;

  await provider.send("evm_increaseTime", [15]);
  await provider.send("evm_mine", []);
  const cleanTx = await (await revRegistry.cleanupExpired(DEFAULT_TENANT_ID, expHashes)).wait();
  const m4CleanupGasPerToken = Number(cleanTx.gasUsed) / 25;

  const bench2Rows = [];
  const issuedScales = [200, 500, 1000, 2000, 5000];
  const revRates = [0.02, 0.05, 0.10];

  for (const totalIssued of issuedScales) {
    for (const rate of revRates) {
      const activeRev = Math.round(totalIssued * rate);
      const merkleBatches = Math.ceil(totalIssued / 50);

      const m3TotalGas = totalIssued * m3RegGas + activeRev * m3RevGas;
      const m4TotalGasNoCleanup =
        merkleBatches * m4MerkleBatchGas + Math.round(activeRev * m4BatchRevGasPerToken);
      const m4CleanupGas = Math.round(activeRev * 0.5 * m4CleanupGasPerToken); // 50% expired cleaned

      const m3StorageSlots = totalIssued; // 1 slot per issued token forever
      const m4StorageSlotsBeforeCleanup = activeRev + merkleBatches * 2;
      const m4StorageSlotsAfterCleanup = Math.round(activeRev * 0.5) + merkleBatches * 2;

      const gasSavingsPct = ((1 - m4TotalGasNoCleanup / m3TotalGas) * 100).toFixed(2);
      const storageSavingsPct = ((1 - m4StorageSlotsAfterCleanup / m3StorageSlots) * 100).toFixed(2);

      bench2Rows.push({
        total_issued_tokens: totalIssued,
        revocation_rate_pct: (rate * 100).toFixed(0),
        active_revocations: activeRev,
        m3_total_gas: m3TotalGas,
        m4_total_gas: m4TotalGasNoCleanup,
        m4_cleanup_gas: m4CleanupGas,
        gas_savings_pct: gasSavingsPct,
        m3_storage_slots: m3StorageSlots,
        m4_slots_before_cleanup: m4StorageSlotsBeforeCleanup,
        m4_slots_after_cleanup: m4StorageSlotsAfterCleanup,
        storage_savings_pct: storageSavingsPct,
      });
    }
  }
  writeCsv(
    "v3_bench2_data_gas.csv",
    [
      "total_issued_tokens",
      "revocation_rate_pct",
      "active_revocations",
      "m3_total_gas",
      "m4_total_gas",
      "m4_cleanup_gas",
      "gas_savings_pct",
      "m3_storage_slots",
      "m4_slots_before_cleanup",
      "m4_slots_after_cleanup",
      "storage_savings_pct",
    ],
    bench2Rows
  );
  summary.benchmarks.bench2_data_gas = {
    m3_single_register_gas: m3RegGas,
    m3_single_remove_gas: m3RevGas,
    m4_merkle_batch50_gas: m4MerkleBatchGas,
    m4_batch_revoke_gas_per_token: Number(m4BatchRevGasPerToken.toFixed(1)),
    m4_cleanup_gas_per_token: Number(m4CleanupGasPerToken.toFixed(1)),
  };

  // =========================================================================
  // BENCHMARK 3: Write Stress Test (Multi-Signer x Batch Size x Wait Time)
  // =========================================================================
  console.log("[3/6] Running Benchmark 3: Write Stress Test (Signers x Batch Sizes x Wait Times)...");
  instance.configure({ mode: "M4", useMultiSigner: true });
  const bench3Rows = [];
  const burstSize = 200;
  const latestBlk = await provider.getBlock("latest");
  const futureExp = Number(latestBlk.timestamp) + 3600;
  let stressSeq = 0;

  // Sweep 1: Signer counts x Batch sizes (0ms wait)
  for (const sCount of [1, 2, 4, 8]) {
    for (const bSize of [10, 25, 50, 100]) {
      instance.configure({ activeSigners: sCount });
      const items = Array.from({ length: burstSize }, (_, i) => ({
        tokenHash: ethers.id(`stress-${stressSeq++}-${i}`),
        expiry: futureExp,
      }));
      const r = await reqJson(baseUrl, "POST", "/revoke/batch", {
        body: { items, batchSize: bSize },
      });
      bench3Rows.push({
        signer_count: sCount,
        batch_size: bSize,
        flush_wait_ms: 0,
        burst_tokens: burstSize,
        tx_count: r.data.txCount,
        total_time_ms: r.ms.toFixed(2),
        revocations_per_sec: (burstSize / (r.ms / 1000)).toFixed(2),
        total_gas: r.data.totalGas,
        gas_per_revocation: r.data.gasPerRevocation,
      });
    }
  }

  // Sweep 2: Flush wait time impact (8 signers, batch=50)
  instance.configure({ activeSigners: 8 });
  for (const waitMs of [25, 100, 250]) {
    const items = Array.from({ length: burstSize }, (_, i) => ({
      tokenHash: ethers.id(`stress-wait-${waitMs}-${i}`),
      expiry: futureExp,
    }));
    const t0 = performance.now();
    await new Promise((res) => setTimeout(res, waitMs));
    const r = await reqJson(baseUrl, "POST", "/revoke/batch", {
      body: { items, batchSize: 50 },
    });
    const totalMs = performance.now() - t0;
    bench3Rows.push({
      signer_count: 8,
      batch_size: 50,
      flush_wait_ms: waitMs,
      burst_tokens: burstSize,
      tx_count: r.data.txCount,
      total_time_ms: totalMs.toFixed(2),
      revocations_per_sec: (burstSize / (totalMs / 1000)).toFixed(2),
      total_gas: r.data.totalGas,
      gas_per_revocation: r.data.gasPerRevocation,
    });
  }

  writeCsv(
    "v3_bench3_write_stress.csv",
    [
      "signer_count",
      "batch_size",
      "flush_wait_ms",
      "burst_tokens",
      "tx_count",
      "total_time_ms",
      "revocations_per_sec",
      "total_gas",
      "gas_per_revocation",
    ],
    bench3Rows
  );
  summary.benchmarks.bench3_write_stress = { rows: bench3Rows.length };

  // =========================================================================
  // BENCHMARK 4: Revocation Speed (Fallback vs Fail-Closed 503)
  // =========================================================================
  console.log("[4/6] Running Benchmark 4: Revocation Speed (Normal Sync, Fallback & Fail-Closed 503)...");
  const bench4Rows = [];
  const trialsPerCase = 25;

  const cases = [
    { policy: "fallback", condition: "healthy_listener" },
    { policy: "fail_closed_503", condition: "healthy_listener" },
    { policy: "fallback", condition: "degraded_listener" },
    { policy: "fail_closed_503", condition: "degraded_listener" },
  ];

  for (const c of cases) {
    instance.configure({ mode: "M4", degradedBehavior: c.policy, useLocalCache: true, useBloomFilter: true });
    for (let t = 1; t <= trialsPerCase; t++) {
      // Ensure healthy before login
      if (instance.cache.listenerKilled) await instance.cache.restartListener();
      await instance.cache.syncOnce();

      const u = lanlUsers[t % lanlUsers.length];
      const login = await reqJson(baseUrl, "POST", "/login", { body: { username: u, skipBcrypt: true } });
      const tok = login.data.token;

      if (c.condition === "degraded_listener") {
        instance.cache.killListener();
      }

      const rev = await reqJson(baseUrl, "POST", "/revoke", { token: tok });
      const tPoll0 = performance.now();
      let polls = 0;
      let blockingStatus = 200;
      while (polls < 100) {
        polls++;
        const pr = await reqJson(baseUrl, "GET", "/protected", { token: tok });
        if (pr.status === 401 || pr.status === 503) {
          blockingStatus = pr.status;
          break;
        }
        await new Promise((r) => setTimeout(r, 5));
      }
      const timeToBlockMs = performance.now() - tPoll0;

      bench4Rows.push({
        trial: t,
        policy: c.policy,
        condition: c.condition,
        revoke_tx_ms: rev.ms.toFixed(3),
        time_to_block_ms: timeToBlockMs.toFixed(3),
        poll_count: polls,
        blocking_http_status: blockingStatus,
        revoked_token_leaked: blockingStatus === 200 ? 1 : 0,
      });
    }
  }
  if (instance.cache.listenerKilled) await instance.cache.restartListener();

  writeCsv(
    "v3_bench4_revocation_speed.csv",
    [
      "trial",
      "policy",
      "condition",
      "revoke_tx_ms",
      "time_to_block_ms",
      "poll_count",
      "blocking_http_status",
      "revoked_token_leaked",
    ],
    bench4Rows
  );
  summary.benchmarks.bench4_revocation_speed = { total_trials: bench4Rows.length };

  // =========================================================================
  // BENCHMARK 5: Failure & Recovery Test (Listener Kill/Restart + RPC Outage)
  // =========================================================================
  console.log("[5/6] Running Benchmark 5: Failure & Recovery Chaos Test...");
  instance.configure({ mode: "M4", degradedBehavior: "fail_closed_503", useLocalCache: true, useBloomFilter: true });
  const bench5Rows = [];

  for (let trial = 1; trial <= 10; trial++) {
    // --- Scenario A: Event Listener Kill & Restart ---
    const issuedA = [];
    for (let i = 0; i < 15; i++) {
      const login = await reqJson(baseUrl, "POST", "/login", {
        body: { username: lanlUsers[(trial * 20 + i) % lanlUsers.length], skipBcrypt: true },
      });
      issuedA.push(login.data);
    }

    instance.cache.killListener();
    // Revoke all 15 while listener is dead
    await reqJson(baseUrl, "POST", "/revoke/batch", {
      body: {
        items: issuedA.map((x) => ({ tokenHash: x.tokenHash, expiry: x.expiry })),
        batchSize: 15,
      },
    });

    let acceptedDuringOutageA = 0;
    let rejected503A = 0;
    for (const x of issuedA) {
      const r = await reqJson(baseUrl, "GET", "/protected", { token: x.token });
      if (r.status === 200) acceptedDuringOutageA++;
      if (r.status === 503) rejected503A++;
    }

    const recoveryMsA = await instance.cache.restartListener();
    let blockedAfterRecoveryA = 0;
    for (const x of issuedA) {
      const r = await reqJson(baseUrl, "GET", "/protected", { token: x.token });
      if (r.status === 401) blockedAfterRecoveryA++;
    }

    bench5Rows.push({
      trial,
      scenario: "listener_kill_restart",
      revoked_tokens_tested: issuedA.length,
      accepted_during_failure: acceptedDuringOutageA,
      fail_closed_503_count: rejected503A,
      recovery_resync_ms: recoveryMsA.toFixed(3),
      blocked_401_after_recovery: blockedAfterRecoveryA,
    });

    // --- Scenario B: Simulated RPC Outage & Recovery ---
    const issuedB = [];
    for (let i = 0; i < 15; i++) {
      const login = await reqJson(baseUrl, "POST", "/login", {
        body: { username: lanlUsers[(trial * 30 + i) % lanlUsers.length], skipBcrypt: true },
      });
      issuedB.push(login.data);
    }
    // Revoke 10 of them BEFORE outage, then simulate RPC outage
    await reqJson(baseUrl, "POST", "/revoke/batch", {
      body: {
        items: issuedB.slice(0, 10).map((x) => ({ tokenHash: x.tokenHash, expiry: x.expiry })),
        batchSize: 10,
      },
    });

    instance.cache.simulateRpcOutage(true);
    let acceptedDuringOutageB = 0;
    let rejected503B = 0;
    for (const x of issuedB.slice(0, 10)) {
      const r = await reqJson(baseUrl, "GET", "/protected", { token: x.token });
      if (r.status === 200) acceptedDuringOutageB++;
      if (r.status === 503) rejected503B++;
    }

    const tRec0 = performance.now();
    instance.cache.simulateRpcOutage(false);
    await instance.cache.syncOnce();
    const recoveryMsB = performance.now() - tRec0;

    let blockedAfterRecoveryB = 0;
    for (const x of issuedB.slice(0, 10)) {
      const r = await reqJson(baseUrl, "GET", "/protected", { token: x.token });
      if (r.status === 401) blockedAfterRecoveryB++;
    }

    bench5Rows.push({
      trial,
      scenario: "rpc_outage_recovery",
      revoked_tokens_tested: 10,
      accepted_during_failure: acceptedDuringOutageB,
      fail_closed_503_count: rejected503B,
      recovery_resync_ms: recoveryMsB.toFixed(3),
      blocked_401_after_recovery: blockedAfterRecoveryB,
    });
  }

  writeCsv(
    "v3_bench5_failure_recovery.csv",
    [
      "trial",
      "scenario",
      "revoked_tokens_tested",
      "accepted_during_failure",
      "fail_closed_503_count",
      "recovery_resync_ms",
      "blocked_401_after_recovery",
    ],
    bench5Rows
  );
  summary.benchmarks.bench5_failure_recovery = {
    total_rows: bench5Rows.length,
    total_revoked_leaks: bench5Rows.reduce((a, r) => a + r.accepted_during_failure, 0),
  };

  // =========================================================================
  // BENCHMARK 6: Feature Toggles (Ablation Study)
  // =========================================================================
  console.log("[6/6] Running Benchmark 6: Feature Toggles / Ablation Study...");
  const configs = [
    { name: "M4_Full_All_ON", mode: "M4", useMerkleBatching: true, useBloomFilter: true, useLocalCache: true, useMultiSigner: true },
    { name: "M4_No_Merkle_Batching", mode: "M4", useMerkleBatching: false, useBloomFilter: true, useLocalCache: true, useMultiSigner: true },
    { name: "M4_No_Bloom_Filter", mode: "M4", useMerkleBatching: true, useBloomFilter: false, useLocalCache: true, useMultiSigner: true },
    { name: "M4_No_Local_Cache", mode: "M4", useMerkleBatching: true, useBloomFilter: false, useLocalCache: false, useMultiSigner: true },
    { name: "M4_Single_Signer_Only", mode: "M4", useMerkleBatching: true, useBloomFilter: true, useLocalCache: true, useMultiSigner: false },
    { name: "M3_Whitelist_Cache", mode: "M3", useMerkleBatching: false, useBloomFilter: false, useLocalCache: true, useMultiSigner: false },
    { name: "M2_Whitelist_RPC", mode: "M2", useMerkleBatching: false, useBloomFilter: false, useLocalCache: false, useMultiSigner: false },
    { name: "M1_JWT_Only", mode: "M1", useMerkleBatching: false, useBloomFilter: false, useLocalCache: false, useMultiSigner: false },
  ];

  const bench6Rows = [];
  const ablN = 60;
  for (const cfg of configs) {
    instance.configure({
      mode: cfg.mode,
      useMerkleBatching: cfg.useMerkleBatching,
      useBloomFilter: cfg.useBloomFilter,
      useLocalCache: cfg.useLocalCache,
      useMultiSigner: cfg.useMultiSigner,
      degradedBehavior: "fail_closed_503",
    });

    const loginTimes = [];
    const protTimes = [];
    const tokens = [];
    let totalLoginGas = 0;

    for (let i = 0; i < ablN; i++) {
      const r = await reqJson(baseUrl, "POST", "/login", {
        body: { username: lanlUsers[i], skipBcrypt: true },
      });
      loginTimes.push(r.ms);
      totalLoginGas += r.data.gasUsed || 0;
      tokens.push(r.data);
    }

    if (cfg.mode === "M4" && cfg.useMerkleBatching) {
      const flushed = await instance.merkleBatcher.flushAll();
      for (const f of flushed) totalLoginGas += f.gasUsed || 0;
    }
    if (cfg.mode === "M3" || cfg.mode === "M4") {
      await instance.cache.syncOnce();
    }

    for (const t of tokens) {
      const pr = await reqJson(baseUrl, "GET", "/protected", { token: t.token });
      protTimes.push(pr.ms);
    }

    // Measure 200-token revocation burst throughput for M4 configs
    let revBurstTps = 0;
    if (cfg.mode === "M4") {
      const burstItems = Array.from({ length: 200 }, (_, i) => ({
        tokenHash: ethers.id(`ablation-${cfg.name}-${i}`),
        expiry: futureExp,
      }));
      const br = await reqJson(baseUrl, "POST", "/revoke/batch", {
        body: { items: burstItems, batchSize: 25 },
      });
      revBurstTps = Number((200 / (br.ms / 1000)).toFixed(2));
    }

    bench6Rows.push({
      configuration: cfg.name,
      mode: cfg.mode,
      merkle_batching: cfg.useMerkleBatching ? "ON" : "OFF",
      bloom_filter: cfg.useBloomFilter ? "ON" : "OFF",
      local_cache: cfg.useLocalCache ? "ON" : "OFF",
      multi_signer: cfg.useMultiSigner ? "ON" : "OFF",
      login_mean_ms: mean(loginTimes).toFixed(3),
      protected_mean_ms: mean(protTimes).toFixed(3),
      protected_p95_ms: percentile(protTimes, 95).toFixed(3),
      login_gas_per_token: (totalLoginGas / ablN).toFixed(1),
      revoke_burst_tps: revBurstTps,
    });
  }

  writeCsv(
    "v3_bench6_ablation_toggles.csv",
    [
      "configuration",
      "mode",
      "merkle_batching",
      "bloom_filter",
      "local_cache",
      "multi_signer",
      "login_mean_ms",
      "protected_mean_ms",
      "protected_p95_ms",
      "login_gas_per_token",
      "revoke_burst_tps",
    ],
    bench6Rows
  );
  summary.benchmarks.bench6_ablation_toggles = { configurations: bench6Rows.length };

  fs.writeFileSync(
    path.join(RESULTS_DIR, "v3_benchmark_summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
    "utf-8"
  );

  instance.stopBackgroundWorkers();
  await new Promise((resolve) => server.close(resolve));
  if (ganacheProvider && ganacheProvider.disconnect) await ganacheProvider.disconnect();

  console.log("\n=== ALL 6 V3.0 BENCHMARKS COMPLETED SUCCESSFULLY ===");
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});

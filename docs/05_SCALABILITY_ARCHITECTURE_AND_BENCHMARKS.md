# Section 7: Enterprise Scalability Model, 4-Mode Server & Empirical Benchmarks (BD-DLAS v3.0)

---

## 7.1 From Whitelist to Revocation-Only Scalability (`RevocationRegistry.sol`)

While `TokenRegistryV2` (Modes **M2** and **M3**) proves the security advantage of on-chain session validation, anchoring every login individually scales on-chain state linearly with total issuance ($O(N_{\text{issued}})$). **BD-DLAS v3.0** introduces a second smart contract, `contracts/RevocationRegistry.sol`, engineered for high-throughput enterprise workloads:

1. **Revocation-Only Storage**: Persists *only* revoked token hashes paired with their expiration timestamps (`revocations[tenantId][tokenHash] = expiry`), reducing state growth from $O(N_{\text{issued}})$ to $O(N_{\text{revoked}})$.
2. **Batched Revocation (`batchRevoke`)**: Revokes bursts of tokens in a single EVM transaction, amortizing base transaction overhead down to **`24,616.1` gas/revocation** at batch size 100.
3. **Expired Storage Cleanup (`cleanupExpired`)**: Deletes expired revocations (`expiry <= block.timestamp`) from EVM storage, reclaiming state and bounding long-term contract size.
4. **Write-Once Merkle Root Anchoring (`storeMerkleRoot`) & On-Chain Proof Checker (`verifyMerkleProof`)**: Bundles newly issued JWT hashes off-chain into sorted-pair `keccak256` Merkle roots and anchors each batch immutably (duplicate `batchId` overwrites revert). Any token's issuance can be verified on-chain via `verifyMerkleProof` in $O(\log_2 B)$ hashing steps.
5. **Emergency Pause & Tenant-Level RBAC**: `superAdmin` emergency circuit breaker (`pause()` / `unpause()`) plus strict per-tenant isolation (`tenantAdmins` and multi-signer `tenantSigners`), preventing cross-tenant interference while enabling parallel multi-signer dispatch.

---

## 7.2 Unified 4-Mode Express/JWT Architecture (`M1`–`M4`)

A single Express.js/JWT gateway (`server/app.js`) dynamically switches across four architectural modes:

| Mode | On Login (`/login`) | On Protected Request (`/protected`) | Revocation Mechanism |
| :--- | :--- | :--- | :--- |
| **M1** | Stateless JWT (0 chain calls) | Local HS256 JWT verification only | None (vulnerable until TTL expiry) |
| **M2** | Blocking on-chain `registerToken` | Live RPC `validateToken` on every request | Single-signer `removeToken` |
| **M3** | Blocking on-chain `registerToken` | Event-synced local whitelist cache | Single-signer `removeToken` + cache sync |
| **M4** | **0 ms chain wait**; async periodic `storeMerkleRoot` | **Bloom Filter + Exact Map** revocation cache fed by event listener | **Multi-signer parallel `batchRevoke`** + fail-closed `503` / RPC fallback |

---

## 7.3 Automated Test Coverage (`test/`, 20 Passing Tests)

- `test/contracts.test.js`: Verifies both `TokenRegistryV2` and `RevocationRegistry` (single/batch revoke, `cleanupExpired` with EVM time advancement, write-once `storeMerkleRoot`, on-chain `verifyMerkleProof`, emergency `pause`/`unpause`, and multi-tenant RBAC isolation).
- `test/primitives.test.js`: JS unit tests for sorted-pair Merkle trees/proofs (`1` to `100` leaves), Bloom Filter (`0%` false negatives, empirical FPR `< 5%`), and event-listener kill/restart cache resyncing.
- `test/server_modes.test.js`: Live HTTP integration tests across all 4 modes (`M1`–`M4`) plus simulated RPC outage fail-closed `HTTP 503` verification.

---

## 7.4 Six-Suite Scalability, Stress, Chaos & Ablation Benchmarks (Real LANL CSR Users)

All 6 benchmarks were executed live against the Express HTTP server and compiled Solidity 0.8.18 contracts on a local London EVM using **1,000 real unique enterprise users** from `data/lanl_replay_workload.csv`.

### Benchmark 1 — User Scaling (`M1`–`M4` at `1,000` Real LANL Users)

| Mode | Mean Login (ms) | Mean `/protected` (ms) | Login Throughput (RPS) | `/protected` Throughput (RPS) | Est. 1,000-User Login Gas |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **M1 (JWT-Only)** | 2.14 | 1.99 | 466.59 | 502.29 | 0 |
| **M2 (Whitelist + RPC)** | 25.40 | 6.28 | 39.36 | 159.05 | 49,583,850 |
| **M3 (Whitelist + Cache)** | 32.60 | 1.82 | 30.67 | 549.60 | 49,584,300 |
| **M4 (Scalability Model)** | **2.20** | **1.52** | **454.91** | **657.65** | **0 (blocking)** |

### Benchmark 2 — Data & Gas: `M3` vs. `M4` (5,000 Issued Tokens, 5% Revocation Rate)
- **Cumulative EVM Gas**: `M3` consumes **`254,999,750` gas** vs. `M4` **`14,836,050` gas** — a **`94.18%` gas reduction**.
- **On-Chain Storage Slots**: `M3` permanently occupies **`5,000` slots**; `M4` occupies `450` slots before cleanup and **`325` slots after `cleanupExpired()`** — a **`93.50%` state reduction**.

### Benchmark 3 — Write Stress Test (Multi-Signer × Batch Size × Flush Wait Time)
- Scaling `batchRevoke` batch size from `10 → 100` across `200`-token bursts raised throughput from `127.36` to **`210.62 revocations/sec`** and reduced per-revocation gas from `28,449.6` to **`24,616.1` gas** (`-13.5%`).
- Adding flush wait delays (`0 → 25 → 100 → 250 ms` at batch size 50) traded latency for batching efficiency (`176.14 → 173.61 → 156.61 → 140.77 rev/sec`).

### Benchmark 4 — Revocation Speed: Fallback vs. Fail-Closed `503` (`n = 100` Trials)
- **Zero Revoked Token Leaks (`0 / 100`)** across all four test conditions:
  - Healthy listener + Fallback (`HTTP 401`): Mean **`18.57 ms`** (P95 `29.88 ms`).
  - Healthy listener + Fail-Closed (`HTTP 401`): Mean **`20.11 ms`** (P95 `31.14 ms`).
  - Degraded listener + RPC Fallback (`HTTP 401`): Mean **`6.83 ms`** (P95 `9.06 ms`).
  - Degraded listener + Fail-Closed (`HTTP 503`): Mean **`1.98 ms`** (P95 `2.76 ms`).

### Benchmark 5 — Chaos Failure & Recovery Test (20 Trials, 250 Revoked Tokens)
- **Event Listener Kill/Restart (10 trials, 150 tokens)** & **Simulated RPC Outage (10 trials, 100 tokens)**:
  - Revoked tokens accepted during failure: **`0 / 250` (`0.00%` leak rate)**.
  - Fail-closed `HTTP 503` rejections during failure: **`250 / 250` (`100.00%`)**.
  - Blocked `HTTP 401` after automatic resync recovery: **`250 / 250` (`100.00%`)**.
  - Mean recovery/resync time: **`13.04 ms`** (listener restart) and **`9.87 ms`** (RPC restoration).

### Benchmark 6 — Feature Toggles / Ablation Study (`M4` Component Contributions)

| Configuration | Merkle Batch | Bloom Filter | Local Cache | Multi-Signer | Login (ms) | `/protected` (ms) | Login Gas / Token | Burst Revoke (TPS) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **M4 Full (All ON)** | ON | ON | ON | ON | **2.30** | **1.88** | **2,678.1** | **196.88** |
| M4 No Merkle Batching | OFF | ON | ON | ON | 32.12 | 1.69 | 80,346.6 | 179.22 |
| M4 No Bloom Filter | ON | OFF | ON | ON | 2.40 | 1.92 | 2,678.3 | 178.42 |
| M4 No Local Cache | ON | OFF | OFF | ON | 2.59 | 7.59 | 2,678.3 | 177.93 |
| M4 Single Signer Only | ON | ON | ON | OFF | 2.50 | 2.22 | 2,677.9 | 164.91 |

**Key Ablation Verdict:** Disabling **Merkle Batching** increases login latency **14.0×** and issuance gas **30.0×**; disabling the **Local Cache** slows `/protected` reads **4.0×**; disabling **Multi-Signer** cuts mass-revocation throughput by **16.2%**; and disabling the **Bloom Filter** removes fixed-memory $O(1)$ negative filtering before exact map lookups.

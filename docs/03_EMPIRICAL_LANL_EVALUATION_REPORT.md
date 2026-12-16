# Section 6: Empirical Evaluation on Real LANL CSR Enterprise Logs (BD-DLAS v2.0)

---

## 6.1 Dataset Provenance & Experimental Scale

All synthetic mock data (`makeusers.js`, 4–20 rows) from the legacy prototype has been replaced with authentic government enterprise authentication logs from the **Los Alamos National Laboratory (LANL) Comprehensive, Multi-Source Cyber-Security Events** dataset (`https://csr.lanl.gov/data/cyber1/`, CC0 Public Domain, Approval LA-UR-15-23810).

- **Raw Extracted Enterprise Trace**: **2,383,317 real authentication events** streamed from `auth.txt.gz` (spanning 23,520 seconds / 6.53 continuous hours, 8,749 accounts, 2,198 human users, 4,692 computers) + all **749 ground-truth Red Team compromise events** from `redteam.txt.gz`.
- **Live-EVM Replay Workload (`data/lanl_replay_workload.csv`)**: **10,000 stratified real LANL enterprise events** (**500× larger** than the legacy 20-row dataset) spanning **1,075 unique real human users**, **888 source hosts**, and **479 destination hosts**:
  - `1,000` **Signup** (first-seen enterprise users)
  - `2,500` **Login** (`LogOn` / `TGT` Success)
  - `4,000` **Protected** (`TGS` / `AuthMap` resource access — 0-gas EVM `view` validation)
  - `1,500` **Logout** (`LogOff` — explicit `removeToken`)
  - `750` **AuthFailure** (real LANL `Fail` events — rejected at Layer 1 with 0 EVM gas)
  - `250` **RedTeam_Revoke** (real `redteam.txt.gz` credential-hopping compromises)
  - **Protocol Mix**: Kerberos (`8,888`, 88.9%), NTLM (`983`, 9.8%), Negotiate (`129`, 1.3%).

---

## 6.2 Multi-Consensus Performance Comparison (n = 10,000 Real LANL Events / Architecture)

Every event was executed live against compiled **Solidity 0.8.18** bytecode (`TokenRegistry.sol` V1 and `TokenRegistryV2.sol` V2, `evmVersion: london`, optimizer `runs: 200`, `viaIR: true`) with real `jsonwebtoken` HS256 signing/verification, real `bcryptjs` credential hashing, and consensus finality models grounded in Ethereum PoS ($12\text{ s}$ slots), Hyperledger Besu QBFT PoA ($\approx 2\text{ s}$ deterministic finality), and Ethash PoW ($13.5\text{ s}$ mean block time, 3-block confirmation finality).

| Architecture | Mean Latency (ms) | Median P50 (ms) | P95 Tail (ms) | P99 Tail (ms) | Mean BC Time (ms) | Total Gas (V1) | Total Gas (V2) | Red Team Exposure (s) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **JWT-Only (Control)** | 29.91 | 28.32 | 53.81 | 65.15 | 0.00 | 0 | 0 | **172.59 s (Vulnerable)** |
| **BD-DLAS (PoA — QBFT)** | 1,310.22 | 1,813.17 | 2,778.93 | 3,025.89 | 1,280.30 | 271,711,392 | 223,993,380 | **2.31 s (-98.66%)** |
| **BD-DLAS (PoS — Ethereum)** | 6,963.38 | 7,325.99 | 18,602.72 | 22,143.96 | 6,933.47 | 271,711,392 | 223,993,380 | **12.55 s (-92.73%)** |
| **BD-DLAS (PoW — Ethash)** | 21,965.75 | 14,038.12 | 73,590.64 | 95,026.94 | 21,935.83 | 271,711,392 | 223,993,380 | **39.34 s (-77.21%)** |

### Non-Parametric Statistical Significance (State-Changing Write Operations, $n = 5{,}250$/consensus)
- **Kruskal-Wallis H-Test (PoA vs. PoS vs. PoW)**: $H = 13{,}377.37$, $p < 10^{-300}$.
- **Mann-Whitney U-Test ($\text{PoA} < \text{PoS}$)**: $U = 0.0$, $p < 10^{-300}$.
- **Mann-Whitney U-Test ($\text{PoS} < \text{PoW}$)**: $U = 1{,}283{,}932.0$, $p < 10^{-300}$.

---

## 6.3 Smart Contract Gas Optimization (`TokenRegistry` V1 vs. `TokenRegistryV2`)

Across the 10,000-event real LANL workload, single-slot storage packing in `TokenRegistryV2` saved **`47,718,012` EVM gas** (**`-17.56%`** overall across all single transactions), and batching amortized base transaction overhead up to **`-55.99%` per token**:

| Contract Operation | Live EVM Gas / Token | Savings vs. V1 Single `registerToken` |
| :--- | :---: | :---: |
| V1 `registerToken` (2 Storage Slots, Unprotected) | 66,524.0 | Baseline |
| V2 `registerToken` (1 Packed Slot + `onlyAuthServer` + Event) | **51,684.0** | **-22.31%** |
| V2 `batchRegisterTokens` (Batch Size = 5) | **33,398.4** | **-49.79%** |
| V2 `batchRegisterTokens` (Batch Size = 10) | **31,109.9** | **-53.24%** |
| V2 `batchRegisterTokens` (Batch Size = 25) | **29,734.1** | **-55.30%** |
| V2 `batchRegisterTokens` (Batch Size = 50) | **29,276.8** | **-55.99%** |

---

## 6.4 Adversarial Evaluation Against Real LANL Red Team Attacks (`n = 250`)

- **Containment Rate**: **250 / 250 (`100.00%`)** compromised sessions from `redteam.txt.gz` were immediately invalidated on-chain via `revokeAllUserSessions` and verified blocked (`validateToken == false`).
- **Exposure Reduction**: Compared to stateless JWT-Only (**172.59 s** mean remaining TTL vulnerability), BD-DLAS cuts post-compromise attack exposure by **98.66% under PoA (2.31 s)**, **92.73% under PoS (12.55 s)**, and **77.21% under PoW (39.34 s)**.
- **Brute-Force / Failure Resilience**: All **750 / 750** real LANL `AuthFailure` events were rejected off-chain with **0 EVM gas** spent.

---

## 6.5 Positioning Against Related Peer-Reviewed Literature

| Study | Consensus Evaluated | Dataset Used | Token Revocation | Key Comparison to BD-DLAS v2.0 |
| :--- | :--- | :--- | :--- | :--- |
| **Fotiou et al. (2020)** [arXiv:2001.10461] | Ethereum (Single) | Synthetic OAuth flows | Per-token | BD-DLAS v2.0 adds O(1) epoch mass-revocation & real LANL Red Team testing |
| **Awan et al. (2022)** [PMC8781821] | PoA vs. PoW | Simulated WSN traffic | Node-level | Confirms PoA's superior latency/gas; BD-DLAS v2.0 adds PoS + JWT-Only control |
| **Jin & Omote (2024)** [PMC11392242] | Ethereum Goerli | Synthetic test calls | Proof-based | BD-DLAS v2.0 reduces per-token registration gas via single-slot packing + batching |
| **Saleh & Cevik (2025)** [PMC12609132] | PoW, PoS, PoA, PBFT | Smart-grid IoT sim | Validator-scored | Validates our PoA/PoS energy-latency trade-off; BD-DLAS v2.0 grounds results in real LANL enterprise logs |

---

## 6.6 Mandatory Academic Citations (BibTeX)

```bibtex
@InProceedings{akent-2015-enterprise-data,
  author    = {Alexander D. Kent},
  title     = {{Cybersecurity Data Sources for Dynamic Network Research}},
  year      = {2015},
  booktitle = {Dynamic Networks in Cybersecurity},
  month     = jun,
  publisher = {Imperial College Press}
}
@Misc{kent-2015-cyberdata1,
  author       = {Alexander D. Kent},
  title        = {{Comprehensive, Multi-Source Cyber-Security Events}},
  year         = {2015},
  howpublished = {Los Alamos National Laboratory},
  doi          = {10.17021/1179829}
}
```

---

## 6.7 Complete Index of 26 Publication-Grade 300-DPI Graphs

- **Core PoS Operational Metrics (`graphs/`, 16 PNGs)**: `avg_processing_time.png`, `time_distribution.png`, `gas_usage.png`, `component_breakdown.png`, `time_series.png`, `operation_heatmap.png`, `gas_usage_pie.png`, `correlation_heatmap.png`, `stacked_time_components.png`, `separate_time_components.png`, `percentage_time_components.png`, `time_components_histograms.png`, `transaction_commit_time.png`, `system_throughput.png`, `overall_latency_distribution.png`, `stage_execution_times.png`.
- **Multi-Consensus Comparisons (`graphs/comparison/`, 4 PNGs)**: `comparative_latency.png`, `comparative_blockchain_time.png`, `comparative_gas_usage.png`, `comparative_latency_distribution.png`.
- **Enhanced Research Figures (`graphs/enhanced/`, 6 PNGs)**: `01_tail_latency_cdf_p50_p95_p99.png`, `02_redteam_compromise_exposure_window.png`, `03_v1_vs_v2_gas_and_batch_amortization.png`, `04_lanl_protocol_and_workload_profile.png`, `05_consensus_radar_tradeoff_matrix.png`, `06_real_lanl_vs_legacy_synthetic.png`.

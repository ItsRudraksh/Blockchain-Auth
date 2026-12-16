# Blockchain-Auth (BD-DLAS v2.0)

**Blockchain-Driven Dual-Layer Authentication System** empirically evaluated on **10,000 real enterprise authentication events** (and **250 real Red Team compromises**) from the **Los Alamos National Laboratory (LANL) Comprehensive, Multi-Source Cyber-Security Events** dataset (`csr.lanl.gov/data/cyber1/`, DOI: `10.17021/1179829`).

## Key Verified Results (`n = 10,000` Real LANL Events on Live Solidity 0.8.18 EVM)

| Architecture | Mean Latency | P95 Tail | Total Gas (V2) | Red Team Exposure (`n=250`) |
| :--- | :---: | :---: | :---: | :---: |
| **JWT-Only (Control)** | 29.91 ms | 53.81 ms | 0 | 172.59 s (Vulnerable) |
| **BD-DLAS (PoA — QBFT)** | 1,310.22 ms | 2,778.93 ms | 223,993,380 | **2.31 s (-98.66%)** |
| **BD-DLAS (PoS — Ethereum)** | 6,963.38 ms | 18,602.72 ms | 223,993,380 | **12.55 s (-92.73%)** |
| **BD-DLAS (PoW — Ethash)** | 21,965.75 ms | 73,590.64 ms | 223,993,380 | **39.34 s (-77.21%)** |

- **Smart Contract Gas Optimization (`TokenRegistryV2.sol`)**: `-17.56%` overall workload gas (`47.7M` gas saved), `-22.31%` single-token registration (`51,684` vs `66,524`), up to **`-55.99%` gas/token** with batching (batch size 50), plus `onlyAuthServer` access control and O(1) epoch mass-revocation.
- **Zero-Gas Brute-Force Defense**: `750 / 750` real LANL `AuthFailure` events rejected off-chain with `0` EVM gas spent.
- **Statistical Significance**: Kruskal-Wallis $H = 13{,}377.37$ ($p < 10^{-300}$); Mann-Whitney U confirms $\text{PoA} < \text{PoS} < \text{PoW}$ ($p < 10^{-300}$).

## Repository Structure
- `contracts/` — `TokenRegistry.sol` (V1 baseline) & `TokenRegistryV2.sol` (single-slot packed, access-controlled, batch + O(1) revocation).
- `server/` — Upgraded Express.js gateway (`main.js`) + compiled ABIs (`TokenRegistry.json`, `TokenRegistryV2.json`).
- `scripts/` — Reproducible local pipeline (`prepare_lanl_workload.py`, `run_lanl_benchmark.js`, `generate_all_graphs_and_stats.py`, `deploy.js`).
- `data/` — 10,000-event real LANL CSR replay workload (`lanl_replay_workload.csv`) + `redteam.txt.gz` + dataset stats.
- `results/` — Complete telemetry CSVs for all 4 architectures, V1 vs. V2 gas, batch amortization, Red Team security, and statistical summaries.
- `graphs/` — **26 publication-grade 300-DPI PNG charts** (`16` core PoS + `4` multi-consensus comparison + `6` enhanced research charts).
- `docs/` — Formal paper-ready documentation:
  1. `01_SYSTEM_ARCHITECTURE_AND_EQUATIONS.md` (Section 4 + Mermaid diagrams)
  2. `02_KEY_MANAGEMENT_AND_SECURITY_MODEL.md` (Section 5 + Threat Matrix)
  3. `03_EMPIRICAL_LANL_EVALUATION_REPORT.md` (Section 6 + Tables + Literature + BibTeX)
  4. `04_LOCAL_REPRODUCTION_AND_GIT_GUIDE.md` (Zero-cloud local run + Git v2.0 guide)

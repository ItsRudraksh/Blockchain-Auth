# Local Reproduction & Clean Git v2.0 Migration Guide

---

## 1. Zero-Cloud Local Reproduction (No API Keys Required)

All 10,000-event real LANL CSR benchmark CSVs, statistical summaries, and 26 PNG graphs are **already pre-generated** in `results/` and `graphs/`. To re-run the entire live EVM benchmark and regenerate all charts locally:

```bash
# 1. Install dependencies (local in-process Ganache London EVM + Hardhat + Ethers + Express)
npm install

# 2. Compile TokenRegistry.sol (V1) and TokenRegistryV2.sol (V2)
npx hardhat compile

# 3. Execute all 10,000 real LANL CSR events live on local EVM
node scripts/run_lanl_benchmark.js

# 4. Regenerate all 26 300-DPI charts + Kruskal-Wallis / Mann-Whitney U stats
pip install pandas numpy matplotlib seaborn scipy
python3 scripts/generate_all_graphs_and_stats.py
```

---

## 2. Running the Express REST API Locally (No MongoDB Cloud Required)

`server/main.js` automatically falls back to an in-memory credential store when `MONGO_URI` is unset:

```bash
# Terminal 1: Start local Ganache EVM
npx ganache --port 8545

# Terminal 2: Deploy TokenRegistryV2 to localhost, set CONTRACT_ADDRESS & PRIVATE_KEY in .env, then run:
node server/main.js
```

---

## 3. Clean Git v2.0 Migration to `ItsRudraksh/Blockchain-Auth`

> **Important Note**: Your GitHub repository `https://github.com/ItsRudraksh/Blockchain-Auth` is currently marked **Archived** (read-only). First go to **Settings -> Danger Zone -> Unarchive this repository** on GitHub before pushing.

Then run the PowerShell 7+ migration script provided alongside this ZIP to cleanly replace the legacy v1 synthetic files with this spotless v2.0 release on `main` (while preserving full v1 git history via a `v1-legacy-synthetic` tag).

# Blockchain-Driven Dual-Layer Authentication System (BD-DLAS v3.0)

**Empirical Multi-Consensus & Enterprise Scalability Evaluation on Real Los Alamos National Laboratory (LANL) CSR Enterprise Logs (`n = 10,000` Events + 6-Suite Scalability Benchmarks)**

## Highlights
- **Two Audited Smart Contracts (Solidity `0.8.18`, London EVM)**:
  - `contracts/TokenRegistryV2.sol` (Whitelist baseline for Modes M2/M3; single-slot packed, `onlyAuthServer`, O(1) `revokeAllUserSessions`, `-55.99%` batched registration gas).
  - `contracts/RevocationRegistry.sol` (Scalability model for Mode M4; revocation-only storage, `batchRevoke`, `cleanupExpired`, write-once `storeMerkleRoot`, on-chain `verifyMerkleProof`, emergency `pause`/`unpause`, and multi-tenant RBAC).
- **Unified 4-Mode Express/JWT Server (`server/app.js`, `M1`–`M4`)**: Switchable between stateless JWT (`M1`), on-chain whitelist + RPC (`M2`), on-chain whitelist + event cache (`M3`), and non-blocking 0-ms-login Merkle batching + multi-signer parallel `batchRevoke` + Bloom Filter/Exact Map cache (`M4`).
- **Automated Test Suite (`test/`)**: **20 passing tests** covering both contracts, sorted-pair Merkle proofs, Bloom Filter FPR, cache kill/restart resyncing, and all 4 HTTP server modes + fail-closed `503`.
- **100% Local Execution**: Zero cloud deployment or external API keys required.

## Quick Local Run
```bash
npm install
npx hardhat compile
npm test                    # Run all 20 contract, primitive & 4-mode server tests
npm run benchmark:v3        # Run all 6 v3.0 scalability, stress, chaos & ablation benchmarks
npm run graphs:v3           # Regenerate all 6 v3.0 300-DPI charts in graphs/v3_scalability/
AUTH_MODE=M4 npm run server # Start local 4-mode server on http://localhost:3000
```

## Documentation (`docs/`)
1. `docs/01_SYSTEM_ARCHITECTURE_AND_EQUATIONS.md` — Dual-layer BD-DLAS architecture & formal equations.
2. `docs/02_KEY_MANAGEMENT_AND_SECURITY_MODEL.md` — EOA key isolation, RBAC hardening, and threat model.
3. `docs/03_EMPIRICAL_LANL_EVALUATION_REPORT.md` — 10,000-event real LANL CSR multi-consensus evaluation (`PoA`, `PoS`, `PoW`, `JWT-Only`).
4. `docs/04_LOCAL_REPRODUCTION_AND_GIT_GUIDE.md` — Offline local reproduction guide.
5. `docs/05_SCALABILITY_ARCHITECTURE_AND_BENCHMARKS.md` — `RevocationRegistry.sol`, Modes `M1`–`M4`, test coverage, and all 6 scalability/stress/chaos/ablation benchmarks.

# Section 5: Backend Key Management, Access Control, and Security Model (BD-DLAS v2.0)

---

## 5.1 Dedicated Backend Externally Owned Account (EOA)

To execute state-changing transactions (`registerToken`, `batchRegisterTokens`, `removeToken`, `revokeAllUserSessions`) against `TokenRegistryV2.sol`, the Express.js authentication gateway operates with a dedicated Ethereum **Externally Owned Account (EOA)** derived via ECDSA over the `secp256k1` elliptic curve:
- **End-User Abstraction**: End-users never hold ETH, manage wallets, or sign blockchain transactions. They authenticate with standard enterprise credentials (Kerberos/NTLM/password) and receive HTTP-only JWT cookies.
- **Cryptographic Separation of Concerns**: Only the backend gateway holds the `PRIVATE_KEY` required to sign transactions; end-users cannot directly invoke state mutations on `TokenRegistryV2.sol`.

---

## 5.2 Smart Contract Access Control Hardening (V1 -> V2 Fix)

A critical vulnerability audited in the legacy V1 contract (`TokenRegistry.sol`) was that `registerToken` and `removeToken` were declared `public` with **zero caller restriction**, allowing any external address on a public network to register spoofed hashes or maliciously invalidate active user sessions.

**BD-DLAS v2.0 (`TokenRegistryV2.sol`) eliminates this vulnerability** by binding the deployer's EOA address as an immutable `authServer` at construction time and enforcing `onlyAuthServer` on every state-mutating function:

```solidity
address public immutable authServer;

modifier onlyAuthServer() {
    require(msg.sender == authServer, "Unauthorized: caller is not authServer");
    _;
}
```

Because `authServer` is declared `immutable`, it is embedded directly in runtime bytecode rather than storage—adding **near-zero gas overhead** while providing strict cryptographic write authorization.

---

## 5.3 Threat Model & Mitigation Matrix

| Threat Vector | Stateless JWT-Only | BD-DLAS v1 (Legacy) | BD-DLAS v2.0 (Upgraded) |
| :--- | :--- | :--- | :--- |
| **Stolen JWT Replay / Credential Hopping (LANL Red Team)** | **Vulnerable** until full 300s TTL expires (mean 172.59s exposure) | Single-token `removeToken` only; attacker's other sessions survive | **Mitigated in O(1) gas** via `revokeAllUserSessions(H_user)` — 100% (250/250) blocked within 1 block finality (2.31s PoA / 12.55s PoS) |
| **Unauthorized Smart Contract Tampering** | N/A | **Vulnerable** (`public` write functions) | **Mitigated** via `immutable authServer` + `onlyAuthServer` modifier |
| **Credential Stuffing / Brute-Force Gas Exhaustion** | Rejected off-chain | Rejected off-chain | **Zero-Gas Defense**: 750/750 real LANL `AuthFailure` events rejected at Layer 1 with **0 EVM gas** |
| **On-Chain PII / Token Payload Leakage** | N/A | Mitigated (`keccak256` token hash) | **Mitigated**: Only `keccak256(token)` and `keccak256(user)` stored on-chain |
| **Audit Trail Repudiation / Log Tampering** | Centralized logs can be altered | Implicit tx history only | **Immutable SIEM Audit Events** (`TokenRegistered`, `TokenRemoved`, `UserCompromiseRevoked`) |

---

## 5.4 Production Key Storage Recommendations

While local benchmarks load the EOA key from `.env` (`process.env.PRIVATE_KEY`), production enterprise deployments should isolate `authServer` signing keys inside a **Hardware Security Module (HSM)** or KMS (e.g., HashiCorp Vault Transit, AWS KMS `ECC_SECG_P256K1`, or Azure Key Vault) with automated key rotation via a multi-sig admin proxy.

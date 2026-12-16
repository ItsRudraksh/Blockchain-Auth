# Section 4: Proposed Blockchain-Driven Dual-Layer Authentication System (BD-DLAS v2.0)
## System Architecture, Formal Protocol Equations, and Consensus Modeling

---

## 4.1 Architectural Overview

Traditional JSON Web Token (JWT) authentication achieves low latency through stateless verification, but suffers from a critical security vulnerability: once a JWT is issued, it cannot be immediately revoked upon credential compromise or lateral movement without introducing a centralized revocation blacklist (which re-creates a single point of failure).

The **Blockchain-Driven Dual-Layer Authentication System (BD-DLAS v2.0)** resolves this trade-off by pairing:
1. **Layer 1 (Off-Chain Fast Path)**: Cryptographic credential verification (`bcrypt`) + HMAC-SHA256 signed JWT issuance (`jsonwebtoken`), ensuring invalid login attempts are rejected locally with **zero on-chain gas expenditure**.
2. **Layer 2 (On-Chain Immutable State & Revocation)**: An access-controlled, single-slot packed Ethereum smart contract (`TokenRegistryV2.sol`) storing only $\text{keccak256}$ token hashes, expiration timestamps, and per-user security epochs.

```mermaid
flowchart TB
    User(["Enterprise User / Host (LANL CSR)"])
    subgraph Backend["Layer 1: Express.js Authentication Gateway"]
        API["REST Endpoints: /signup, /login, /protected, /logout, /security/revoke-user"]
        AuthMW["Dual-Layer Auth Middleware (JWT HS256 + On-Chain State Check)"]
        CredDB[("User Credential Store (bcrypt Hash)")]
    end
    subgraph Blockchain["Layer 2: EVM Smart Contract & Consensus Layer"]
        Contract["TokenRegistryV2.sol (onlyAuthServer, Packed 256-bit Slot)"]
        EpochMap["userSecurityEpoch[userIdHash] (O(1) Mass Revocation)"]
        Consensus{"Consensus Layer: PoA (QBFT) | PoS (Ethereum) | PoW (Ethash)"}
    end

    User <--> API
    API --> AuthMW
    AuthMW --> CredDB
    AuthMW --> Contract
    Contract --> EpochMap
    Contract --> Consensus
```

---

## 4.2 Formal Phase-by-Phase Protocol Equations

Let $U_i$ denote an enterprise user identity (e.g., `U748@DOM1` from the LANL CSR trace), $P_i$ their credential, $K_s$ the server JWT secret, and $t_{\text{now}}$ the current Unix epoch timestamp.

### Phase 1: User Registration & Initial Token Anchoring (`/signup`)
1. **Credential Hashing**:
   $$H_{\text{pwd}}(U_i) = \text{bcrypt}(P_i, \text{cost}=10)$$
2. **JWT Generation**:
   $$T_{\text{JWT}} = \text{Sign}_{K_s}\!\left(\{\text{sub}: U_i,\ \text{iat}: t_{\text{now}},\ \text{exp}: t_{\text{now}} + \Delta_{\text{TTL}}\}\right), \quad \Delta_{\text{TTL}} = 300\text{ s}$$
3. **Privacy-Preserving On-Chain Hashing** (zero PII stored on-chain):
   $$H_{\text{token}} = \text{keccak256}(T_{\text{JWT}}), \qquad H_{\text{user}} = \text{keccak256}(U_i)$$
4. **Single-Slot Packed Smart Contract Registration** (`TokenRegistryV2.sol`):
   $$\text{Tx}_{\text{reg}} = \text{registerToken}\!\left(H_{\text{token}},\ H_{\text{user}},\ t_{\text{exp}}\right)$$
   $$\text{tokens}[H_{\text{token}}] \leftarrow \left(\text{expiry}=t_{\text{exp}},\ \text{userEpoch}=E(H_{\text{user}}),\ \text{isValid}=\text{true}\right)$$

### Phase 2: User Authentication & Zero-Gas Brute-Force Rejection (`/login`)
- If $\text{Verify}_{\text{bcrypt}}(P_i, H_{\text{pwd}}(U_i)) = \text{false}$, the gateway immediately returns `HTTP 401` and **halts before Layer 2**:
  $$\text{Gas}(\text{AuthFailure}) = 0, \qquad L_{\text{AuthFailure}} = L_{\text{DB}}$$
- Otherwise, a fresh $T_{\text{JWT}}$ is minted and anchored via $\text{Tx}_{\text{reg}}$.

### Phase 3: Dual-Layer Access Control (`/protected` — LANL `TGS`/`AuthMap`)
A protected resource request succeeds if and only if **all three conditions** hold simultaneously:
$$\text{GrantAccess}(T_{\text{JWT}}, U_i) \iff \text{VerifyJWT}_{K_s}(T_{\text{JWT}}) \ \land\ \text{UserExists}(U_i) \ \land\ \text{ValidateOnChain}(H_{\text{token}}, H_{\text{user}})$$
where the zero-gas read-only EVM `view` call evaluates:
$$\text{ValidateOnChain}(H_{\text{token}}, H_{\text{user}}) \equiv \text{info.isValid} \ \land\ \left(t_{\text{block}} < \text{info.expiry}\right) \ \land\ \left(\text{info.userEpoch} \ge E(H_{\text{user}})\right)$$

### Phase 4: Explicit Session Termination (`/logout` — LANL `LogOff`)
$$\text{Tx}_{\text{rem}} = \text{removeToken}(H_{\text{token}}) \implies \text{tokens}[H_{\text{token}}].\text{isValid} \leftarrow \text{false}$$

### Phase 5: O(1) Emergency Compromise Mass-Revocation (`/security/revoke-user` — LANL `RedTeam_Revoke`)
When an intrusion detection system or SIEM flags lateral movement / credential hopping for user $U_i$ (as in LANL `redteam.txt.gz`), `TokenRegistryV2` increments the user's on-chain security epoch in **constant $O(1)$ gas** regardless of how many active tokens $m$ the attacker holds:
$$\text{Tx}_{\text{revoke}} = \text{revokeAllUserSessions}(H_{\text{user}}) \implies E(H_{\text{user}}) \leftarrow E(H_{\text{user}}) + 1$$
Every pre-existing token with $\text{info.userEpoch} < E(H_{\text{user}})$ becomes instantaneously invalid on the next `validateToken` check.

```mermaid
sequenceDiagram
    participant Attacker as Compromised Host (LANL Red Team)
    participant SIEM as Enterprise SIEM / Auth Gateway
    participant V2 as TokenRegistryV2.sol (EVM)

    Attacker->>SIEM: Replay stolen JWT (still within 300s TTL)
    Note over SIEM: Stateless JWT-Only would ALLOW this request!
    SIEM->>V2: revokeAllUserSessions(keccak256(user)) [O(1) Gas]
    V2-->>SIEM: Tx Confirmed (Epoch incremented: E_u -> E_u + 1)
    Attacker->>SIEM: GET /protected (with stolen JWT)
    SIEM->>V2: validateToken(H_token, H_user) [0 Gas View Call]
    V2-->>SIEM: false (info.userEpoch < E_u)
    SIEM-->>Attacker: HTTP 401/403 — Compromised Session Blocked
```

---

## 4.3 End-to-End Latency, Batch Amortization & Exposure Window Equations

1. **Total Request Latency**:
   $$L_{\text{total}} = L_{\text{JWT}} + L_{\text{DB}} + L_{\text{BC}}(\mathcal{C}, \text{op})$$
   where $\mathcal{C} \in \{\text{JWT-Only}, \text{PoA}, \text{PoS}, \text{PoW}\}$ determines block inclusion & finality latency:
   - **JWT-Only**: $L_{\text{BC}} = 0$
   - **PoA (Hyperledger Besu QBFT / Clique)**: Deterministic 1-block finality ($\approx 2\text{ s}$ block time)
   - **PoS (Ethereum / Sepolia)**: Fixed $12\text{ s}$ slot cadence with economic slashing finality
   - **PoW (Ethash)**: Stochastic Poisson mining ($\lambda^{-1} \approx 13.5\text{ s}$) requiring $k=3$ confirmations ($\text{Erlang}(3, \lambda)$)

2. **Batch Registration Gas Amortization** (`batchRegisterTokens` for batch size $B$):
   $$\text{Gas}_{\text{per-token}}(B) = \frac{G_{\text{base}} + B \cdot G_{\text{slot}}}{B} = \frac{21{,}000 + G_{\text{overhead}}}{B} + G_{\text{slot}}$$
   As $B$ increases from $1 \to 50$, per-token EVM gas drops from $51{,}684$ to $29{,}276.8$ (**$-55.99\%$** vs. V1's $66{,}524$).

3. **Post-Compromise Attacker Exposure Window Reduction**:
   $$\text{Reduction}(\mathcal{C}) = \left(1 - \frac{\overline{W}_{\text{revoke}}(\mathcal{C})}{\overline{W}_{\text{JWT-TTL}}}\right) \times 100\%$$
   where $\overline{W}_{\text{JWT-TTL}}$ is the mean remaining token lifetime under stateless JWT and $\overline{W}_{\text{revoke}}(\mathcal{C})$ is the mean on-chain revocation finality time.

**4. Proposed Blockchain-Driven Dual-Layer Authentication System**

The proliferation of web-based services necessitates robust and secure authentication mechanisms. Traditional systems, while mature, can be susceptible to centralized points of failure and challenges in providing transparent, auditable session management. This paper proposes a Blockchain-Driven Dual-Layer Authentication System (BD-DLAS) that enhances conventional JSON Web Token (JWT) based authentication with a decentralized validation layer leveraging blockchain technology. The primary objective of BD-DLAS is to ensure that the lifecycle of authentication tokens is managed with enhanced security, transparency, and auditability.

The BD-DLAS architecture is designed to operate on an Ethereum-compatible blockchain network. As configured in the project's `hardhat.config.js` for deployment to the Sepolia testnet (or a local Hardhat node for development), the system inherently benefits from the **Proof of Stake (PoS)** consensus mechanism employed by such networks. This consensus layer is fundamental to the enhanced security and reliability of the on-chain token management.

**Delving Deeper into Proof of Stake (PoS) and its Relevance to BD-DLAS: A Comparative Perspective**
In a PoS system, network participants, known as validators, lock up (or "stake") a certain amount of the native cryptocurrency to earn the right to validate transactions and propose new blocks. The selection of which validator gets to create the next block is typically determined by a combination of factors, including the size of their stake and often an element of randomization, to prevent excessive centralization of power. When considering its application in BD-DLAS, PoS presents several advantages over other prominent consensus mechanisms like Proof of Work (PoW) and, in certain contexts, Proof of Authority (PoA).

The key advantages PoS brings to BD-DLAS, especially in comparison to alternatives, are:

- **Enhanced Security through Economic Incentives vs. Computational Power (PoW) or Designated Trust (PoA)**:

  - **PoS**: Validators have a direct financial incentive to act honestly. Malicious behavior, such as attempting to approve fraudulent transactions related to `TokenRegistry.sol` (e.g., falsely registering or invalidating a token hash), would typically result in the loss of their staked cryptocurrency ("slashing"). This economic disincentive significantly raises the _cost of attack_.
  - **PoW**: Security relies on the computational power of miners. An attacker would need to amass over 51% of the network's hashing power to compromise the chain, which is resource-intensive but focuses on computational rather than direct economic stake. For a system like BD-DLAS, where the value of manipulating token states might be high, PoS's direct economic penalty for misbehavior offers a strong deterrent.
  - **PoA**: Security is derived from the reputation and identity of a limited set of pre-authorized validators. While efficient, PoA can introduce risks of centralization or censorship if the authorities collude or are compromised. PoS, with a sufficiently distributed stake, offers a more decentralized trust model better suited for a broadly applicable authentication system.

- **Immutability and Finality**:

  - **PoS & PoW**: Both offer strong immutability once transactions are sufficiently confirmed. For BD-DLAS, this means that once a `registerToken` or `removeToken` transaction is finalized, the record of that token's state change in `TokenRegistry.sol` is practically irreversible, crucial for auditability and trust. PoS networks often aim for faster finality than traditional PoW chains.
  - **PoA**: Can offer very fast finality, but its trustworthiness is tied to the integrity of the validator set. The immutability in PoA is conditional on the continued honesty and security of these authorities.

- **Decentralization and Fault Tolerance**:

  - **PoS**: Aims to allow a broader set of participants to act as validators compared to permissioned systems like PoA, by lowering the barrier to entry to primarily an economic stake. This can lead to a more resilient and censorship-resistant network if the stake is well-distributed.
  - **PoW**: While permissionless, PoW has shown tendencies towards centralization in mining pools due to economies of scale in hardware and energy costs.
  - **PoA**: Is inherently more centralized as it relies on a known, fixed set of validators. While this can be suitable for private/consortium chains, for a system aiming for broad, trustworthy authentication, PoS's potential for greater decentralization is advantageous. The distributed nature ensures that the `TokenRegistry.sol` remains accessible and its state verifiable even if some individual validators face issues.

- **Energy Efficiency and Resource Consumption**:
  - **PoS**: This is a standout advantage. PoS is significantly more energy-efficient than PoW because it replaces PoW's intensive computational puzzle-solving with a virtualized "mining" process based on stake. For BD-DLAS, which involves potentially frequent on-chain state updates for token lifecycles, the lower energy footprint makes PoS a more sustainable and cost-effective long-term solution for maintaining the `TokenRegistry.sol`.
  - **PoW**: Notorious for high energy consumption, making it less ideal for applications where frequent, small state changes are recorded on-chain if sustainability is a concern.
  - **PoA**: Also very energy-efficient as it doesn't involve competitive mining. However, PoS often provides a better balance of energy efficiency with broader decentralization potential than PoA.

The `TokenRegistry.sol` smart contract, while its internal logic is simple (managing a mapping of token hashes to their validity and expiry), implicitly relies on these robust properties provided by the underlying PoS consensus mechanism:

- The `require(!tokens[tokenHash].isValid, "Token already exists");` statement in `registerToken` is effective because the blockchain state, secured by PoS's economic disincentives against tampering, prevents an attacker from easily reordering or omitting a previous registration to insert a duplicate without facing significant economic penalties or being rejected by honest validators.
- The `block.timestamp` used in `validateToken` is a secure and globally agreed-upon timestamp provided by the active validator (selected via PoS rules), ensuring consistent time-based validation across the network. The integrity of this timestamp is part of what validators stake their funds on.
- The atomicity of transactions (they either fully complete or not at all) guaranteed by the blockchain ensures that state changes like `tokens[tokenHash] = TokenInfo(true, expiry);` are executed completely and correctly if the transaction is deemed valid by the PoS consensus.

In summary, while PoW offers robust security through computational work and PoA offers efficiency through trusted authorities, PoS strikes a compelling balance for BD-DLAS. It provides strong economic security, high energy efficiency, and the potential for significant decentralization, making it an excellent foundation for managing critical authentication token states in a trustworthy and auditable manner via the `TokenRegistry.sol` smart contract. The consensus mechanism, therefore, ensures that all transactions recorded on the blockchain related to `TokenRegistry.sol` are immutable, agreed upon by a distributed network of validators with vested economic interest, and resistant to censorship or single points of failure. This decentralized agreement provides a high degree of trust and integrity for the on-chain components of the authentication state, effectively complementing the off-chain JWT processing.

**4.0.1. Performance Analysis of Consensus Mechanisms**

A detailed performance analysis was conducted to quantify the trade-offs between Proof of Stake (PoS), Proof of Work (PoW), and Proof of Authority (PoA) within the BD-DLAS framework. The analysis focused on key performance indicators: blockchain transaction time, overall request latency, and gas consumption.

**Blockchain Validation Time Comparison**

This metric isolates the time required for on-chain operations. The graph below clearly shows that PoA is the fastest, while PoW is significantly slower and more variable than PoS.

![Comparative Blockchain Time](graphs/comparison/comparative_blockchain_time.png)

**Latency Distribution Comparison**

The box plot provides a statistical summary of the end-to-end request latency. It highlights the high variability and significantly higher median latency of the PoW model, whereas PoA is consistently fast. PoS demonstrates a predictable and moderate latency, reinforcing its suitability for this system.

![Comparative Latency Distribution](graphs/comparison/comparative_latency_distribution.png)

**Analysis Conclusion**

The empirical data supports the architectural choice of PoS. It successfully balances the performance and scalability of PoA with the robust decentralization and security of PoW, making it the superior choice for a secure, yet responsive, authentication system.

**4.1 User Registration Phase**

The User Registration Phase is the initial process where a new user establishes an identity within the BD-DLAS. This phase involves creating both a traditional account record in a centralized database and registering an initial session token context on the blockchain, linking the user's session to an immutable ledger.

**4.1.1 Stage 1: User Input and Initial Validation**
The prospective user \(U_i\) initiates the registration process by submitting their chosen `username` and `password` via an HTTP request to the backend system (an Express.js server, as detailed in `server/main.js`). The request is first processed by validation middleware (`validateRequest` in `server/main.js`) which checks for basic input requirements, such as minimum length for username and password.

- Username: Must be a string of at least 3 characters.
- Password: Must be a string of at least 4 characters (though a higher minimum, e.g., 6-8, is generally recommended for production systems).

**4.1.2 Stage 2: Uniqueness Check and Credential Hashing**
Upon successful initial validation, the system queries the `MongoDB` database (connection URI specified via `process.env.MONGO_URI`) using Mongoose: `User.findOne({ username })`. This ensures that the provided `username` is unique. If the `username` already exists, the registration process is halted, and an HTTP 400 error with the message "User already exists" is returned. If the `username` is unique, the user's `password` is securely hashed using the `bcrypt.hash(password, 10)` function, where `10` represents the salt rounds. This results in a `hashedPassword` that is computationally infeasible to reverse.

**4.1.3 Stage 3: Database Record Creation**
A new user document is created using the Mongoose model: `new User({ username, password: hashedPassword })`. This document is then saved to the `MongoDB` database: `await newUser.save()`. This record serves as the primary store for user identity and traditional credential verification.

**4.1.4 Stage 4: Session Token Generation (JWT)**
A JSON Web Token (JWT), denoted as \(T\_{JWT}\), is generated for the newly registered user using the `jsonwebtoken` library: `jwt.sign({ username }, SECRET, { expiresIn: "5m" })`.

- Payload: Contains the `username` of \(U_i\).
- Secret: Signed with a server-side `SECRET` (from `process.env.SECRET`).
- Expiration: Configured with a 5-minute lifespan (`expiresIn: "5m"`).

**4.1.5 Stage 5: Blockchain Token Registration**
The generated \(T*{JWT}\) is then cryptographically hashed using the `ethers.js` utility function, which internally uses keccak256: `ethers.keccak256(ethers.toUtf8Bytes(token))` to produce \(H*{token}\).
\[ H*{token} = \text{keccak256}(T*{JWT}) \]
An on-chain expiration timestamp \(t*{chain_exp}\) is calculated as `Math.floor(Date.now() / 1000) + 300` (current Unix timestamp + 300 seconds / 5 minutes).
A transaction is prepared and sent to the `TokenRegistry.sol` smart contract (address from `process.env.CONTRACT_ADDRESS`, ABI from `TokenRegistry.json`) via the `ethers.js` wallet instance (configured with `process.env.PRIVATE_KEY` and provider URL, e.g., Infura for Sepolia or `http://127.0.0.1:8545` for local Hardhat node).
This transaction calls the `registerToken(bytes32 tokenHash, uint256 expiry)` function:
\[ \text{Tx}*{ ext{register}} = \text{await contract.registerToken}(H*{token}, t*{chain_exp}) \]
The system then waits for the transaction to be mined: `const receipt = await Tx_register.wait()`. The gas used for this transaction is captured from `receipt.gasUsed.toString()`.
The `TokenRegistry.sol` contract implements this function as:

```solidity
function registerToken(bytes32 tokenHash, uint256 expiry) public {
    require(!tokens[tokenHash].isValid, "Token already exists");
    tokens[tokenHash] = TokenInfo(true, expiry);
}
```

Here, `TokenInfo` is a `struct { bool isValid; uint256 expiry; }`, and `tokens` is a `mapping(bytes32 => TokenInfo)`. The `require` statement prevents re-registration of an already valid token hash. This records \(H*{token}\) as valid on the blockchain until \(t*{chain_exp}\). The user is then issued the \(T\_{JWT}\) via an HTTP-only cookie: `res.cookie("token", token, { httpOnly: true, maxAge: 300000 })`.

**4.2 User Authentication Phase**

The User Authentication Phase enables registered users to gain access to the system by verifying their credentials and establishing a new authenticated session, which is also anchored to the blockchain, mirroring the registration process in terms of token generation and on-chain recording.

**4.2.1 Stage 1: Credential Submission**
The user \(U_i\) submits their `username` and `password` to the `/login` endpoint of the backend system.

**4.2.2 Stage 2: Credential Verification**
The system retrieves the user record: `const user = await User.findOne({ username })`. The submitted `password` is then compared against the stored `hashedPassword` using `await bcrypt.compare(password, user.password)`. If the user is not found or the password comparison fails, an HTTP 401 error with "Invalid credentials" is returned.

**4.2.3 Stage 3: Session Token Generation (JWT)**
If credential verification is successful, a new \(T\_{JWT}\) is generated for this session, identical in structure and signing to Stage 4.1.4: `jwt.sign({ username }, SECRET, { expiresIn: "5m" })`.

**4.2.4 Stage 4: Blockchain Token Registration**
Analogous to Stage 4.1.5, the new \(T*{JWT}\) is hashed to \(H*{token}\). The `registerToken(H_{token}, t_{chain\_exp})` function on the `TokenRegistry.sol` smart contract is invoked via a blockchain transaction, including awaiting mining and capturing `gasUsed`. This activates the new token hash on-chain. The user is issued the \(T\_{JWT}\) via an HTTP-only cookie.

**4.3 Access Control and Token Validation Phase**

This phase is critical for securing resources and ensuring that only users with currently valid and active sessions can access them. It involves a dual validation: a local JWT check followed by an on-chain state verification. This is typically handled by an authentication middleware (`authMiddleware` in `server/main.js`).

**4.3.1 Stage 1: Token Extraction and Local JWT Verification**
When a user attempts to access a protected route (e.g., `/protected`), the \(T\_{JWT}\) is extracted from their HTTP cookie: `const token = req.cookies?.token`. If no token is present, a `TOKEN_MISSING` error is triggered, resulting in an HTTP 401 response.
The backend system then verifies this JWT locally using `const decoded = jwt.verify(token, SECRET)`. This step:

1.  Validates the signature of the JWT using the server's `SECRET`.
2.  Checks the `exp` (expiration) claim within the JWT payload against the current time.
    If local JWT verification fails (e.g., signature mismatch, expired token), `jsonwebtoken` throws an error, which is caught, and access is denied (typically an HTTP 401 response).

**4.3.2 Stage 2: User Existence Check**
The `username` (or other user identifier) is extracted from the `decoded` JWT payload. The `MongoDB` database is queried to ensure the user associated with the token still exists and is active: `const user = await User.findOne({ username: decoded.username })`. If the user is not found, a `TOKEN_MISSING` error is effectively raised, leading to an HTTP 401 response.

**4.3.3 Stage 3: Blockchain Token Validation**
If the JWT is locally valid and the corresponding user exists, the original \(T*{JWT}\) (from the cookie) is hashed to \(H*{token}\) using `ethers.keccak256(ethers.toUtf8Bytes(token))`. The system then calls the `validateToken(bytes32 tokenHash)` view function of the `TokenRegistry.sol` smart contract:
\[ \text{isValid}_{ ext{chain}} = \text{await contract.validateToken}(H_{token}) \]
The `TokenRegistry.sol` smart contract implements this as:

```solidity
function validateToken(bytes32 tokenHash) public view returns (bool) {
    return
        tokens[tokenHash].isValid &&
        block.timestamp < tokens[tokenHash].expiry;
}
```

This function returns `true` if the `tokenHash` entry in the `tokens` mapping has `isValid` set to `true` and the current `block.timestamp` (provided by the blockchain network) is less than the token's stored `expiry` timestamp. This call, being a `view` function, reads blockchain state but does not create a new transaction or consume gas from the caller (though nodes processing the read might incur costs). If `isValid_chain` is `false`, a `TOKEN_MISSING` error is raised, resulting in an HTTP 401 response.

**4.3.4 Stage 4: Access Grant**
If all preceding checks succeed—local JWT verification (Stage 4.3.1), user existence check (Stage 4.3.2), and blockchain token validation (Stage 4.3.3)—the `authMiddleware` calls `next()`, allowing the request to proceed to the protected resource's handler.

**4.4 Session Termination (Logout) Phase**

This phase handles the explicit invalidation of a user's session, ensuring that the associated token can no longer be used for accessing protected resources, both by clearing client-side state and by marking the token as invalid on the blockchain.

**4.4.1 Stage 1: Token Identification**
Upon receiving a logout request at the `/logout` endpoint (which itself is protected by `authMiddleware`), the system identifies the \(T\_{JWT}\) associated with the current user session from `req.cookies?.token`.

**4.4.2 Stage 2: Blockchain Token Invalidation**
The \(T*{JWT}\) is hashed to \(H*{token}\) using `ethers.keccak256(ethers.toUtf8Bytes(token))`. A transaction is then sent to the `TokenRegistry.sol` smart contract, calling the `removeToken(bytes32 tokenHash)` function:
\[ \text{Tx}_{ ext{remove}} = \text{await contract.removeToken}(H_{token}) \]
The system awaits transaction mining: `const receipt = await Tx_remove.wait()`, and captures `gasUsed`.
The `TokenRegistry.sol` contract implements this as:

```solidity
function removeToken(bytes32 tokenHash) public {
    require(tokens[tokenHash].isValid, "Token does not exist");
    tokens[tokenHash].isValid = false;
}
```

This function first ensures the token exists and is valid, then sets its `isValid` flag to `false` in the `tokens` mapping, effectively invalidating the token hash on the blockchain.

**4.4.3 Stage 3: Client-Side Session Cleanup**
The HTTP-only cookie containing the \(T\_{JWT}\) is cleared from the user's browser using `res.clearCookie("token", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" })`. An HTTP 200 response with a "Logged out successfully" message is then sent.

**4.5 Data and State Management**

The BD-DLAS utilizes a hybrid approach for data and state management:

- **User Credentials**: Stored in `MongoDB`, comprising usernames and `bcrypt`-hashed passwords. This remains the centralized source of truth for primary user identification and is managed via Mongoose schemas.
- **Authentication Token State**: The lifecycle (validity, expiry) of JWT _hashes_ is managed by the `TokenRegistry.sol` smart contract on the Ethereum blockchain. The `tokens` mapping (`mapping(bytes32 => TokenInfo)`) within the contract is the core data structure for this, where `TokenInfo` is a `struct { bool isValid; uint256 expiry; }`. Only `keccak256` hashes of the JWTs are stored on-chain, preserving the confidentiality of JWT payloads. The blockchain provides an immutable, tamper-evident ledger for these token states, validated by network consensus.

**4.6 Transaction Recording and Auditability**

All state-changing operations on the `TokenRegistry.sol` smart contract (i.e., `registerToken` and `removeToken`) are executed as blockchain transactions.

- These transactions, once mined and confirmed by the network's consensus mechanism (e.g., PoS on Sepolia), provide a permanent, verifiable, and chronological audit trail of when specific token hashes were activated and deactivated.
- Each transaction incurs a gas cost, reflective of the computational resources consumed on the Ethereum network. The `gasPrice` is set to `"auto"` in `hardhat.config.js` for Sepolia, allowing the network to determine appropriate pricing. The `gasUsed` for each transaction is programmatically captured from the transaction receipt in `server/main.js`.
- The system architecture, through the `formatResponse` middleware in `server/main.js`, supports tracking and returning key performance metrics in API responses. These include `jwtValidationTime`, `dbQueryTime`, `blockchainValidationTime` (for `validateToken` execution or transaction mining for `registerToken`/`removeToken`), and `gasUsed`. This data is crucial for evaluating the system's efficiency, operational costs, and the performance implications of the dual-layer approach.

**Implementation Details:**
The backend is developed using Node.js with the Express.js framework (`express@4.21.2`). `MongoDB` serves as the user credential database, interacted with via `mongoose@8.10.1`. `ethers.js@6.13.5` is utilized for interacting with the Ethereum blockchain. Smart contract development and local testing are facilitated by `Hardhat@2.22.17` (using the Ethereum Development Runtime - EDR), with Solidity version `0.8.18` being used for the `TokenRegistry.sol` contract, compiled with specific optimizer settings (`runs: 200`, `viaIR: true`) and targetting the `london` EVM version. Other key libraries include `bcrypt@5.1.1` for password hashing, `jsonwebtoken@9.0.2` for JWT management, and `cookie-parser` for handling HTTP cookies. Environment variables are managed using `dotenv`.

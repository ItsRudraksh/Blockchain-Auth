**5. Backend Key Management and Transaction Authorization**

**5.1 Introduction**

For the proposed Blockchain-Driven Dual-Layer Authentication System (BD-DLAS) to interact with the deployed `TokenRegistry.sol` smart contract and execute state-changing operations (such as `registerToken` and `removeToken`), the backend application requires its own distinct identity on the target blockchain network (e.g., Sepolia testnet). This identity takes the form of an Externally Owned Account (EOA), controlled by a unique cryptographic key pair (public and private key). Utilizing a dedicated EOA for the backend ensures a clear separation between the operational identity of the server application on the blockchain and the identities of the end-users interacting with the system. It also provides a controllable mechanism for managing the permissions and resources (like testnet Ether for gas fees) associated with the backend's on-chain activities.

**5.2 Key Pair Generation and Management**

The generation and management of the cryptographic keys for the backend's EOA follow standard procedures within the Ethereum ecosystem.

- **5.2.1 EOA Generation**: A standard Ethereum key pair was generated using established cryptographic libraries employing the Elliptic Curve Digital Signature Algorithm (ECDSA) with the secp256k1 curve. This process yields a private key, which must be kept confidential, and a corresponding public key from which the public blockchain address is derived. This generated address serves as the unique identifier for the backend application on the blockchain network. Standard wallet software or cryptographic tools capable of generating Ethereum-compatible keys can be employed for this purpose.

- **5.2.2 Testnet Asset Acquisition**: To execute transactions on a public test network such as Sepolia, the backend's EOA requires a small balance of the network's native token (SepoliaETH) to cover gas fees associated with state-changing smart contract interactions (like `registerToken` and `removeToken`). This testnet Ether was acquired through publicly available, network-specific faucet services. These services distribute small amounts of test Ether to valid addresses for development and testing purposes, allowing the backend EOA to pay for the computational cost of its transactions without requiring real assets.

- **5.2.3 Private Key Storage**: The security of the entire on-chain component of the backend relies heavily on the confidentiality of the generated private key. Compromise of this key would allow an attacker to impersonate the backend on the blockchain, potentially registering or removing tokens maliciously. In this implementation, the private key is stored securely outside of the main application codebase, typically utilizing environment variables (accessed via `process.env.PRIVATE_KEY` in the Node.js environment). This practice helps prevent accidental exposure of the key in version control systems. For production environments, more robust key management solutions, such as hardware security modules (HSMs) or dedicated secrets management services (e.g., AWS Secrets Manager, Azure Key Vault, HashiCorp Vault), would be strongly recommended to further enhance security and control access to the private key.

**5.3 Transaction Signing and Submission**

The backend application utilizes the securely stored private key to authorize and send transactions to the blockchain network.

- **5.3.1 Signer Instantiation**: Within the backend application (`server/main.js`), an Ethereum interaction library (such as ethers.js) is used to create a "signer" or "wallet" object. This object is instantiated by combining the backend's private key (retrieved from the secure environment variable) with a connection (a "provider") to the target Ethereum network node (e.g., an Infura endpoint for Sepolia or a local Hardhat node URL). This signer object encapsulates the private key and provides methods for signing transactions.

- **5.3.2 Transaction Authorization**: When the backend logic determines that a state change is required in the `TokenRegistry.sol` contract (i.e., during the execution of Stages 4.1.5, 4.2.4, or 4.4.2), it constructs the appropriate function call (`registerToken` or `removeToken` with the necessary parameters). This function call is then used to create a raw blockchain transaction. The instantiated signer object automatically uses the backend's private key to cryptographically sign this raw transaction. This signature proves that the transaction originates from the EOA associated with the private key and authorizes the state change.

- **5.3.3 Transaction Submission and Confirmation**: The signed transaction is then submitted to the connected Ethereum node via the provider. The node broadcasts the transaction to the network. Validators on the network (operating under the PoS consensus rules) will eventually include the valid, signed transaction in a block. The backend application typically waits for the transaction to be mined and confirmed (`await tx.wait()`) before proceeding, ensuring the state change has been successfully recorded on the blockchain.

**5.4 Security Considerations**

The security model for the backend's on-chain interactions hinges on the management of the private key.

- **Private Key Security**: As emphasized in 5.2.3, protecting the backend's private key is paramount. Its exposure negates the security benefits of using the blockchain for token validation. Secure storage mechanisms and strict access controls are essential.
- **Separation of Concerns**: Using a dedicated EOA for the backend clearly separates the server's administrative capabilities on the blockchain from end-user accounts and actions. Users authenticate via their credentials, while the backend authenticates its blockchain actions via its private key. This prevents a compromised user account from directly manipulating the `TokenRegistry.sol` state, assuming the backend logic correctly enforces permissions before initiating blockchain transactions.

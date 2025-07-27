# New System Diagrams

This document contains new diagrams for the Blockchain-Auth system, inspired by the provided reference images and created using pure Mermaid syntax.

## System Architecture Diagram

This diagram provides a detailed view of the system architecture, showing the flow of authentication and the interaction between the different components.

```mermaid
graph TD
    subgraph User Interaction
        User([👤 User])
        User -- "1. Signup/Login Request" --> Backend
    end

    subgraph Backend [Backend Server - Express.js]
        direction LR
        subgraph API [API Layer]
            Routes["🛣️ API Routes</br>/signup, /login, /logout, /protected"]
        end

        subgraph CoreLogic [Core Logic]
            AuthMiddleware["🔒 Auth Middleware"]
            TokenService["🔑 Token Generation</br>JWT"]
            DBService["💾 DB Service</br>Mongoose"]
            BlockchainService["⛓️ Blockchain Service</br>Ethers.js"]
        end

        API -- "2. Process Request" --> CoreLogic
    end

    subgraph DataAndLedger [Data Stores & Ledger]
        direction TB
        MongoDB[("🗄️ MongoDB</br>User Credentials")]

        subgraph BlockchainNetwork [Blockchain Network]
            direction TB
            SmartContract["📄 TokenRegistry.sol</br>Smart Contract"]
            Ledger["<font size=5>🔗</font> Distributed Ledger</br>Immutable Token States"]
            Consensus["🤝 Proof of Stake</br>Consensus"]

            SmartContract --> Ledger
            Ledger --> Consensus
        end
    end

    CoreLogic -- "3a. Store/Verify User" --> MongoDB
    CoreLogic -- "3b. Register/Validate/Remove Token" --> SmartContract

    subgraph Cryptography [Asymmetric Cryptography]
        direction TB
        subgraph TokenHashing [Token Hashing]
            PlainText["Plain Text JWT"] -- "SHA-256 Hash" --> CipherText["Hashed Token"]
        end
        subgraph OnChainStorage [On-Chain Storage]
            PublicKey["Backend's Public Key</br>Address"] -- "Signs Transaction" --> Transaction["Blockchain Transaction"]
            PrivateKey["Backend's Private Key</br>Stored Securely"] --> PublicKey
        end
    end

    Backend -- "Manages" --> Cryptography

    style Backend fill:#f9f,stroke:#333,stroke-width:2px
    style User Interaction fill:#ccf,stroke:#333,stroke-width:2px
    style DataAndLedger fill:#cfc,stroke:#333,stroke-width:2px
    style Cryptography fill:#fcf,stroke:#333,stroke-width:2px
```

## Consensus Mechanism Comparison

This diagram provides a comparison of Proof of Stake (PoS), Proof of Work (PoW), and Proof of Authority (PoA) consensus mechanisms, based on our analysis.

```mermaid
graph TD
    subgraph ConsensusMechanisms [Consensus Mechanism Comparison]
        direction LR

        subgraph PoS [Proof of Stake]
            direction TB
            PoS_Desc["Validators stake ETH to create blocks"]
            PoS_Pros["Pros:\n- Energy Efficient\n- High Security by Economic Incentive\n- Good Decentralization"]
            PoS_Cons["Cons:\n- 'Rich get richer' potential\n- Slashing risk for validators"]
            PoS_Ideal["Ideal For:\nOur Current System\nPublic Chains"]
        end

        subgraph PoW [Proof of Work]
            direction TB
            PoW_Desc["Miners compete to solve puzzles"]
            PoW_Pros["Pros:\n- Most Battle-Tested\n- Highest Decentralization"]
            PoW_Cons["Cons:\n- Very High Energy Use\n- Slow Transaction Speed\n- Risk of 51% Attack"]
            PoW_Ideal["Ideal For:\nHigh-Value Public Blockchains\nE.g., Bitcoin"]
        end

        subgraph PoA [Proof of Authority]
            direction TB
            PoA_Desc["Known, reputable validators approve blocks"]
            PoA_Pros["Pros:\n- Very Fast & Scalable\n- Low Transaction Cost"]
            PoA_Cons["Cons:\n- Centralized\n- Requires Trust in Validators"]
            PoA_Ideal["Ideal For:\nPrivate/Consortium Chains\nSupply Chains"]
        end
    end

    style PoS fill:#D6FFD6,stroke:#333,stroke-width:2px
    style PoW fill:#FFFFD6,stroke:#333,stroke-width:2px
    style PoA fill:#D6D6FF,stroke:#333,stroke-width:2px
```

# System Architecture Diagram: Blockchain-Driven Authentication

This diagram illustrates the high-level architecture of the Blockchain-Driven Authentication system. It shows how user requests are processed through a central backend system that interacts with both a traditional database (MongoDB) for user credential management and a blockchain ledger for decentralized token validation and management via a smart contract.

## Diagram Components and Flow

- **👤 User (Requests)**: Represents the end-user initiating various actions such as signing up, logging in, accessing protected resources, or logging out. These are depicted as different request types (Req1-Req4).

- **Blockchain-Driven Authentication & Authorization System**: This is the core of the application and consists of:

  - **🌐 API Gateway / Express.js Backend**: The entry point for all user requests. It receives HTTP calls, orchestrates the necessary authentication and business logic, and interacts with the data stores.
  - **Core Authentication Processes / Phases**: These represent the distinct stages in the authentication lifecycle, triggered by user actions and managed by the backend:
    - **Registration Phase**: Handles new user signups, including JWT creation, storing user details in MongoDB, and registering a corresponding authentication token on the blockchain via the `TokenRegistry` smart contract's `registerToken` function.
    - **Login/Auth Phase**: Manages existing user logins, including JWT creation and registering an authentication token on the blockchain (again, using `registerToken`).
    - **Access Validation Phase**: Occurs when a user attempts to access a protected resource. It involves verifying the JWT and validating the associated token's status on the blockchain using the `validateToken` function of the smart contract.
    - **Token Invalidation Phase**: Handles user logouts. The JWT cookie is cleared, and the corresponding token is marked as invalid on the blockchain using the `removeToken` function.
    - The arrow from `P4 --> P1` suggests a cyclical flow, where after logging out (or session expiry), a user might re-initiate the authentication process by logging in or signing up again.

- **☁️ Data Cloud / Persistent Storage**: Represents the data storage layers:
  - **🗄️ MongoDB Database**: A NoSQL database used to store traditional user information, such as usernames and hashed passwords.
  - **📜 Ethereum Blockchain Ledger**: The decentralized ledger where the `TokenRegistry` smart contract resides. It stores the state of authentication tokens (cryptographic hashes of JWTs), their expiry times, and their validity status. All interactions with these tokens (registration, validation, removal) are blockchain transactions.

## Interactions

1.  The **User** sends HTTP requests to the **API Gateway**.
2.  The **API Gateway** processes these requests, initiating the relevant **Authentication Phase**.
3.  During these phases, the **API Gateway** interacts with:
    - **MongoDB** for creating/retrieving user credential information.
    - The **Ethereum Blockchain Ledger** by calling functions on the `TokenRegistry` smart contract to manage the lifecycle of authentication tokens.

This architecture aims to enhance security by adding a decentralized layer of token validation to traditional authentication mechanisms.

```mermaid
graph TD
    UserRequests["👤 User<br/>(Req1: Signup, Req2: Login,<br/>Req3: Access Data, Req4: Logout)"]

    subgraph BlockchainAuthSystem["Blockchain-Driven Authentication & Authorization<br/>(Based on Cryptographic Hashes & Smart Contracts)"]
        direction TB
        APIGateway["🌐 API Gateway / Express.js Backend"]

        subgraph ProcessPhases["Core Authentication Processes / Phases"]
            direction LR
            P1["<b>Registration Phase</b><br/>- New User Signup<br/>- Create JWT<br/>- Store User in MongoDB<br/>- Call <i>registerToken</i> on Blockchain"]
            P2["<b>Login/Auth Phase</b><br/>- User Login<br/>- Create JWT<br/>- Call <i>registerToken</i> on Blockchain"]
            P3["<b>Access Validation Phase</b><br/>- Protected Route Access<br/>- Verify JWT<br/>- Call <i>validateToken</i> on Blockchain"]
            P4["<b>Token Invalidation Phase</b><br/>- User Logout<br/>- Clear JWT Cookie<br/>- Call <i>removeToken</i> on Blockchain"]

            P1 --> P2
            P2 --> P3
            P3 --> P4
            P4 --> P1
            %% Represents a cyclical nature or a user completing a session and potentially starting a new one
        end
        APIGateway -- "Initiates & Orchestrates" --> ProcessPhases
    end

    subgraph DataStores["☁️ Data Cloud / Persistent Storage"]
        direction TB
        MongoDB[("🗄️ MongoDB Database<br/>(User Credentials, Profiles)")]
        BlockchainLedger[("📜 Ethereum Blockchain Ledger<br/>(TokenRegistry State: Hashes, Expiry, Validity)")]
    end

    UserRequests -- "HTTP API Calls" --> APIGateway
    APIGateway -- "Manages User Data" --> MongoDB
    ProcessPhases -- "Interacts with (Smart Contract Calls)" --> BlockchainLedger

    %% Styling
    classDef user fill:#E6E6FA,stroke:#4B0082,stroke-width:2px,color:#4B0082
    classDef system fill:#D0E0F0,stroke:#000080,stroke-width:2px,color:#000080
    classDef api fill:#FFFACD,stroke:#FF8C00,stroke-width:1.5px,color:#A52A2A
    classDef phases_group fill:#E0FFFF,stroke:#008B8B,stroke-width:1.5px,color:#000000
    classDef phasebox fill:#F0FFF0,stroke:#2E8B57,stroke-width:1px,color:#000000,text-align:left
    classDef datastores_group fill:#FAF0E6,stroke:#8B4513,stroke-width:2px,color:#8B4513
    classDef db fill:#FFF8DC,stroke:#BDB76B,stroke-width:1px,color:#000000

    class UserRequests user
    class BlockchainAuthSystem system
    class APIGateway api
    class ProcessPhases phases_group
    class P1,P2,P3,P4 phasebox
    class DataStores datastores_group
    class MongoDB,BlockchainLedger db
```

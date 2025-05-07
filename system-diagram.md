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

1. The **User** sends HTTP requests to the **API Gateway**.
2. The **API Gateway** processes these requests, initiating the relevant **Authentication Phase**.
3. During these phases, the **API Gateway** interacts with:
   - **MongoDB** for creating/retrieving user credential information.
   - The **Ethereum Blockchain Ledger** by calling functions on the `TokenRegistry` smart contract to manage the lifecycle of authentication tokens.

This architecture aims to enhance security by adding a decentralized layer of token validation to traditional authentication mechanisms.

## Phase-Wise Authentication Process

This diagram illustrates the blockchain authentication system from a phase-oriented perspective, showing how user requests flow through different processing stages before interacting with the data storage layer.

```mermaid
graph TD
    %% Main entities
    User((👤 User))
    Reqs1[Signup Request]
    Reqs2[Login Request]
    Reqs3[Protected Access]
    Reqs4[Logout Request]

    %% Data storage
    subgraph DataCloud["Data Cloud Storage"]
        MongoDB[(MongoDB<br/>User Database)]
        Blockchain[(Blockchain<br/>TokenRegistry)]
    end

    %% User to requests
    User --> Reqs1
    User --> Reqs2
    User --> Reqs3
    User --> Reqs4

    %% Main process container
    subgraph BlockchainAuth["Blockchain-Driven Authentication Phases"]
        direction TB

        %% The phases are arranged in a hexagonal-like pattern
        subgraph RegPhase["Registration Phase"]
            Reg["User Signup<br/>JWT Creation"]
        end

        subgraph AuthPhase["Authentication Phase"]
            Auth["User Login<br/>Credential Verification"]
        end

        subgraph RequestPhase["Request Phase"]
            Request["Protected Route<br/>Access Requests"]
        end

        subgraph ValidPhase["Validation Phase"]
            Valid["JWT & Blockchain<br/>Token Validation"]
        end

        subgraph StorePhase["Storage Phase"]
            Store["Token Storage<br/>Update Registry"]
        end

        subgraph TermPhase["Termination Phase"]
            Term["Token Invalidation<br/>Session Cleanup"]
        end

        %% Connecting the phases in a cycle/polygon
        RegPhase --> AuthPhase
        AuthPhase --> RequestPhase
        RequestPhase --> ValidPhase
        ValidPhase --> StorePhase
        StorePhase --> TermPhase
        TermPhase --> RegPhase

        %% Additional connections for completeness
        RegPhase --> ValidPhase
        AuthPhase --> StorePhase
        RequestPhase --> TermPhase
    end

    %% Connect requests to phases
    Reqs1 --> RegPhase
    Reqs2 --> AuthPhase
    Reqs3 --> RequestPhase
    Reqs4 --> TermPhase

    %% Phases to data
    RegPhase -.-> MongoDB
    RegPhase -.-> Blockchain
    AuthPhase -.-> MongoDB
    ValidPhase -.-> Blockchain
    StorePhase -.-> Blockchain
    TermPhase -.-> Blockchain

    %% Styling
    classDef userNode fill:#E6E6FA,stroke:#4B0082,stroke-width:2px,color:#000,shape:circle
    classDef reqNode fill:white,stroke:#000,stroke-width:1px,color:#000
    classDef dataNode fill:#FFF8DC,stroke:#B8860B,stroke-width:2px,color:#000
    classDef phaseBox fill:white,stroke:#000,stroke-width:1px,color:#000
    classDef phaseCont fill:none,stroke:#000,stroke-width:2px,color:#000
    classDef mainBox fill:white,stroke:#000,stroke-width:3px,color:#000

    class User userNode
    class Reqs1,Reqs2,Reqs3,Reqs4 reqNode
    class MongoDB,Blockchain dataNode
    class Reg,Auth,Request,Valid,Store,Term phaseBox
    class RegPhase,AuthPhase,RequestPhase,ValidPhase,StorePhase,TermPhase phaseCont
    class BlockchainAuth mainBox
    class DataCloud mainBox

    %% Make dotted lines more visible
    linkStyle 16,17,18,19,20,21 stroke:#0000FF,stroke-width:2.5px,stroke-dasharray:5 5

    %% Make solid lines more visible
    linkStyle 0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15 stroke:#0000FF,stroke-width:2.5px
```

This geometric phase-oriented diagram illustrates how different user requests (signup, login, access, logout) flow through a series of interconnected processing phases in the blockchain authentication system:

1. **Registration Phase**: Handles new user creation and initial token registration
2. **Authentication Phase**: Manages existing user login and credential verification
3. **Request Phase**: Processes protected resource access requests
4. **Validation Phase**: Verifies JWT tokens and their blockchain equivalents
5. **Storage Phase**: Updates the token registry in the blockchain
6. **Termination Phase**: Handles session ending and token invalidation

The phases interact with both MongoDB (for user data) and the Blockchain's TokenRegistry (for token management), forming a complete authentication cycle.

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

## Detailed Operational Flows (Phase-by-Phase)

This second diagram provides a more granular view of the authentication flows in the Blockchain-Auth system. It shows the step-by-step process for each operation type: signup, login, accessing protected resources, and logout.

```mermaid
flowchart TD
    %% Define nodes first
    user[User]
    db[(MongoDB)]
    bc[(Blockchain)]

    subgraph mainContainer[Blockchain Authentication System]
        %% Include all elements inside the main container
        user
        db
        bc

        %% Signup Flow
        subgraph signup[Signup Flow]
            s1[Receive Signup Request]
            s2[Validate Input]
            s3[Check User Exists]
            s4[Hash Password]
            s5[Create User in DB]
            s6[Generate JWT]
            s7[Register Token on Blockchain]
            s8[Return Token Cookie]
            s_err[Error: User Exists]

            s1 --> s2
            s2 --> s3
            s3 -->|No| s4
            s4 --> s5
            s5 --> s6
            s6 --> s7
            s7 --> s8
            s3 -->|Yes| s_err
        end

        %% Login Flow
        subgraph login[Login Flow]
            l1[Receive Login Request]
            l2[Find User in DB]
            l3[Verify Password]
            l4[Generate JWT]
            l5[Register Token on Blockchain]
            l6[Return Token Cookie]
            l_err[Error: Invalid Credentials]

            l1 --> l2
            l2 -->|Found| l3
            l3 -->|Match| l4
            l4 --> l5
            l5 --> l6
            l2 -->|Not Found| l_err
            l3 -->|No Match| l_err
        end

        %% Protected Route Flow
        subgraph protect[Protected Route Access]
            p1[Receive Request with Token]
            p2[Verify JWT]
            p3[Find User in DB]
            p4[Validate Token on Blockchain]
            p5[Return Protected Resource]
            p_err[Error: Unauthorized]

            p1 --> p2
            p2 -->|Valid| p3
            p3 -->|Found| p4
            p4 -->|Valid| p5
            p2 -->|Invalid| p_err
            p3 -->|Not Found| p_err
            p4 -->|Invalid| p_err
        end

        %% Logout Flow
        subgraph logout[Logout Flow]
            o1[Receive Logout Request]
            o2[Remove Token from Blockchain]
            o3[Clear Cookie]

            o1 --> o2
            o2 --> o3
        end

        %% Connections to entities
        user --> s1
        user --> l1
        user --> p1
        user --> o1

        s3 -.-> db
        s5 -.-> db
        s7 -.-> bc

        l2 -.-> db
        l5 -.-> bc

        p3 -.-> db
        p4 -.-> bc

        o2 -.-> bc
    end

    %% Styling with lighter colors
    classDef userNode fill:#E6E6FA,stroke:#4B0082,stroke-width:2px, color:#000
    classDef dbNode fill:#FFF8DC,stroke:#B8860B,stroke-width:2px, color:#000
    classDef bcNode fill:#E0FFFF,stroke:#008B8B,stroke-width:2px, color:#000
    classDef flowNode fill:#F0FFF0,stroke:#2E8B57,stroke-width:1px, color:#000
    classDef errorNode fill:#FFCCCB,stroke:#A52A2A,stroke-width:1px, color:#000
    classDef containerNode fill:#f0f0f8,stroke:#6272a4,stroke-width:2px, color:#000
    classDef flowGroupNode fill:#e8e8e8,stroke:#8be9fd,stroke-width:1px, color:#333333

    class user userNode
    class db,bc dbNode
    class s1,s2,s3,s4,s5,s6,s7,s8,l1,l2,l3,l4,l5,l6,p1,p2,p3,p4,p5,o1,o2,o3 flowNode
    class s_err,l_err,p_err errorNode
    class mainContainer containerNode
    class signup,login,protect,logout flowGroupNode

    linkStyle default stroke:#000, stroke-width:2px;
```

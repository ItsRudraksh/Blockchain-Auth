// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

/**
 * @title RevocationRegistry
 * @notice Scalability-oriented Blockchain-Driven Dual-Layer Authentication System
 *         (BD-DLAS v3.0) smart contract for Mode M4.
 * @dev Architecture:
 *      1. Revocation-Only Storage: stores ONLY revoked token hashes and their expiry
 *         timestamps per tenant (O(N_revoked) instead of O(N_issued)).
 *      2. Batch Revocation: supports multi-signer parallel batchRevoke() transactions.
 *      3. Expired Cleanup: cleanupExpired() deletes expired revocations to reclaim EVM
 *         storage and bound long-term chain state.
 *      4. Write-Once Merkle Root Anchoring: storeMerkleRoot() immutably anchors periodic
 *         batches of newly issued JWT hashes (zero overwrite permitted).
 *      5. On-Chain Merkle Proof Verification: verifyMerkleProof() verifies sorted-pair
 *         keccak256 inclusion proofs against anchored roots.
 *      6. Emergency Pause: superAdmin circuit breaker halts state mutations during incidents.
 *      7. Tenant-Level RBAC: strict tenant isolation with tenantAdmins and multi-signer
 *         tenantSigners per tenantId.
 */
contract RevocationRegistry {
    struct MerkleBatch {
        bytes32 root;
        uint64 timestamp;
        uint32 leafCount;
        address submitter;
    }

    address public superAdmin;
    bool public paused;

    // tenantId => account => role
    mapping(bytes32 => mapping(address => bool)) public tenantAdmins;
    mapping(bytes32 => mapping(address => bool)) public tenantSigners;

    // tenantId => tokenHash => expiryTimestamp (0 means not revoked)
    mapping(bytes32 => mapping(bytes32 => uint64)) public revocations;
    mapping(bytes32 => uint256) public activeRevocationCount;
    uint256 public totalActiveRevocations;

    // tenantId => batchId => MerkleBatch (strictly write-once)
    mapping(bytes32 => mapping(bytes32 => MerkleBatch)) public merkleRoots;
    mapping(bytes32 => uint256) public tenantBatchCount;

    // Events
    event Paused(address indexed by, uint256 timestamp);
    event Unpaused(address indexed by, uint256 timestamp);
    event TenantAdminUpdated(bytes32 indexed tenantId, address indexed admin, bool allowed);
    event TenantSignerUpdated(bytes32 indexed tenantId, address indexed signer, bool allowed);
    event TokenRevoked(bytes32 indexed tenantId, bytes32 indexed tokenHash, uint64 expiry, address indexed signer);
    event TokensBatchRevoked(
        bytes32 indexed tenantId,
        bytes32[] tokenHashes,
        uint64[] expiries,
        uint256 newlyRevokedCount,
        address indexed signer
    );
    event ExpiredRevocationsCleaned(
        bytes32 indexed tenantId,
        uint256 cleanedCount,
        uint256 remainingActive,
        address indexed signer
    );
    event MerkleRootStored(
        bytes32 indexed tenantId,
        bytes32 indexed batchId,
        bytes32 merkleRoot,
        uint32 leafCount,
        uint64 timestamp,
        address indexed submitter
    );

    modifier onlySuperAdmin() {
        require(msg.sender == superAdmin, "Unauthorized: caller is not superAdmin");
        _;
    }

    modifier onlyTenantAdmin(bytes32 tenantId) {
        require(
            msg.sender == superAdmin || tenantAdmins[tenantId][msg.sender],
            "Unauthorized: caller is not tenant admin"
        );
        _;
    }

    modifier onlyTenantSigner(bytes32 tenantId) {
        require(
            tenantSigners[tenantId][msg.sender] ||
                tenantAdmins[tenantId][msg.sender] ||
                msg.sender == superAdmin,
            "Unauthorized: caller is not authorized for tenant"
        );
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "Contract is paused");
        _;
    }

    constructor() {
        superAdmin = msg.sender;
    }

    // -------------------------------------------------------------------------
    // Emergency Pause Controls
    // -------------------------------------------------------------------------

    function pause() external onlySuperAdmin {
        require(!paused, "Already paused");
        paused = true;
        emit Paused(msg.sender, block.timestamp);
    }

    function unpause() external onlySuperAdmin {
        require(paused, "Not paused");
        paused = false;
        emit Unpaused(msg.sender, block.timestamp);
    }

    // -------------------------------------------------------------------------
    // Tenant-Level Permission Management
    // -------------------------------------------------------------------------

    function setTenantAdmin(
        bytes32 tenantId,
        address admin,
        bool allowed
    ) external onlySuperAdmin {
        require(admin != address(0), "Invalid admin address");
        tenantAdmins[tenantId][admin] = allowed;
        emit TenantAdminUpdated(tenantId, admin, allowed);
    }

    function grantTenantSigner(
        bytes32 tenantId,
        address signer
    ) external onlyTenantAdmin(tenantId) {
        require(signer != address(0), "Invalid signer address");
        tenantSigners[tenantId][signer] = true;
        emit TenantSignerUpdated(tenantId, signer, true);
    }

    function revokeTenantSigner(
        bytes32 tenantId,
        address signer
    ) external onlyTenantAdmin(tenantId) {
        tenantSigners[tenantId][signer] = false;
        emit TenantSignerUpdated(tenantId, signer, false);
    }

    function grantTenantSignersBatch(
        bytes32 tenantId,
        address[] calldata signers
    ) external onlyTenantAdmin(tenantId) {
        uint256 len = signers.length;
        for (uint256 i = 0; i < len; ) {
            address s = signers[i];
            require(s != address(0), "Invalid signer address");
            tenantSigners[tenantId][s] = true;
            emit TenantSignerUpdated(tenantId, s, true);
            unchecked {
                ++i;
            }
        }
    }

    // -------------------------------------------------------------------------
    // Revocation-Only Storage & Batch Revocation
    // -------------------------------------------------------------------------

    function revokeToken(
        bytes32 tenantId,
        bytes32 tokenHash,
        uint64 expiry
    ) external whenNotPaused onlyTenantSigner(tenantId) {
        require(tokenHash != bytes32(0), "Invalid token hash");
        require(expiry > 0, "Invalid expiry");
        if (revocations[tenantId][tokenHash] == 0) {
            activeRevocationCount[tenantId] += 1;
            totalActiveRevocations += 1;
        }
        revocations[tenantId][tokenHash] = expiry;
        emit TokenRevoked(tenantId, tokenHash, expiry, msg.sender);
    }

    function batchRevoke(
        bytes32 tenantId,
        bytes32[] calldata tokenHashes,
        uint64[] calldata expiries
    ) external whenNotPaused onlyTenantSigner(tenantId) {
        uint256 len = tokenHashes.length;
        require(len > 0, "Empty batch");
        require(len == expiries.length, "Length mismatch");

        uint256 newlyRevoked = 0;
        for (uint256 i = 0; i < len; ) {
            bytes32 h = tokenHashes[i];
            uint64 exp = expiries[i];
            require(h != bytes32(0), "Invalid token hash");
            require(exp > 0, "Invalid expiry");
            if (revocations[tenantId][h] == 0) {
                unchecked {
                    ++newlyRevoked;
                }
            }
            revocations[tenantId][h] = exp;
            unchecked {
                ++i;
            }
        }

        if (newlyRevoked > 0) {
            activeRevocationCount[tenantId] += newlyRevoked;
            totalActiveRevocations += newlyRevoked;
        }

        emit TokensBatchRevoked(tenantId, tokenHashes, expiries, newlyRevoked, msg.sender);
    }

    function isRevoked(bytes32 tenantId, bytes32 tokenHash) external view returns (bool) {
        uint64 exp = revocations[tenantId][tokenHash];
        return exp != 0 && exp > block.timestamp;
    }

    function getRevocationExpiry(bytes32 tenantId, bytes32 tokenHash) external view returns (uint64) {
        return revocations[tenantId][tokenHash];
    }

    // -------------------------------------------------------------------------
    // Expired Revocation Storage Cleanup
    // -------------------------------------------------------------------------

    function cleanupExpired(
        bytes32 tenantId,
        bytes32[] calldata tokenHashes
    ) external whenNotPaused onlyTenantSigner(tenantId) returns (uint256 cleaned) {
        uint256 len = tokenHashes.length;
        uint256 nowTs = block.timestamp;
        for (uint256 i = 0; i < len; ) {
            bytes32 h = tokenHashes[i];
            uint64 exp = revocations[tenantId][h];
            if (exp != 0 && exp <= nowTs) {
                delete revocations[tenantId][h];
                unchecked {
                    ++cleaned;
                }
            }
            unchecked {
                ++i;
            }
        }
        if (cleaned > 0) {
            activeRevocationCount[tenantId] -= cleaned;
            totalActiveRevocations -= cleaned;
        }
        emit ExpiredRevocationsCleaned(tenantId, cleaned, activeRevocationCount[tenantId], msg.sender);
    }

    // -------------------------------------------------------------------------
    // Write-Once Merkle Root Anchoring & On-Chain Proof Verification
    // -------------------------------------------------------------------------

    function storeMerkleRoot(
        bytes32 tenantId,
        bytes32 batchId,
        bytes32 merkleRoot,
        uint32 leafCount
    ) external whenNotPaused onlyTenantSigner(tenantId) {
        require(batchId != bytes32(0), "Invalid batchId");
        require(merkleRoot != bytes32(0), "Invalid merkle root");
        require(leafCount > 0, "Leaf count must be positive");
        require(
            merkleRoots[tenantId][batchId].timestamp == 0,
            "Merkle root already stored (write-once)"
        );

        uint64 ts = uint64(block.timestamp);
        merkleRoots[tenantId][batchId] = MerkleBatch({
            root: merkleRoot,
            timestamp: ts,
            leafCount: leafCount,
            submitter: msg.sender
        });
        tenantBatchCount[tenantId] += 1;

        emit MerkleRootStored(tenantId, batchId, merkleRoot, leafCount, ts, msg.sender);
    }

    function verifyMerkleProof(
        bytes32 tenantId,
        bytes32 batchId,
        bytes32 leaf,
        bytes32[] calldata proof
    ) external view returns (bool) {
        bytes32 expectedRoot = merkleRoots[tenantId][batchId].root;
        if (expectedRoot == bytes32(0)) {
            return false;
        }

        bytes32 computedHash = leaf;
        uint256 len = proof.length;
        for (uint256 i = 0; i < len; ) {
            bytes32 proofElement = proof[i];
            if (computedHash <= proofElement) {
                computedHash = keccak256(abi.encodePacked(computedHash, proofElement));
            } else {
                computedHash = keccak256(abi.encodePacked(proofElement, computedHash));
            }
            unchecked {
                ++i;
            }
        }
        return computedHash == expectedRoot;
    }
}

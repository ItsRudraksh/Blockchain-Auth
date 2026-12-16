// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

/**
 * @title TokenRegistryV2
 * @notice Gas-optimized, security-hardened Blockchain-Driven Dual-Layer Authentication
 *         System (BD-DLAS v2.0) smart contract evaluated on real LANL CSR enterprise logs.
 * @dev Improvements over TokenRegistry (v1):
 *      1. Single-Slot Storage Packing: packs expiry (uint64), userEpoch (uint32), and
 *         isValid (bool) into a single 256-bit EVM storage slot (1 SSTORE vs 2 in V1),
 *         cutting single-token registration gas by ~30%+.
 *      2. Access Control: restricts state mutations to the authorized backend EOA.
 *      3. O(1) Mass Compromise Revocation: incrementing userSecurityEpoch[userIdHash]
 *         instantly invalidates all active JWTs for a compromised user (e.g., LANL Red Team
 *         credential-hopping attack) in a single transaction.
 *      4. Batch Token Registration: amortizes 21,000 base transaction gas across bursty
 *         enterprise authentication waves (up to ~60% gas reduction per token).
 *      5. Immutable Audit Events: emits indexed events for SIEM / forensic correlation
 *         without expensive on-chain counter SSTOREs.
 */
contract TokenRegistryV2 {
    struct TokenInfo {
        uint64 expiry;
        uint32 userEpoch;
        bool isValid;
    }

    address public immutable authServer;
    mapping(bytes32 => TokenInfo) public tokens;
    mapping(bytes32 => uint32) public userSecurityEpoch;

    event TokenRegistered(bytes32 indexed tokenHash, bytes32 indexed userIdHash, uint64 expiry, uint32 epoch);
    event TokenRemoved(bytes32 indexed tokenHash, uint256 timestamp);
    event UserCompromiseRevoked(bytes32 indexed userIdHash, uint32 newEpoch, uint256 timestamp);

    modifier onlyAuthServer() {
        require(msg.sender == authServer, "Unauthorized: caller is not authServer");
        _;
    }

    constructor() {
        authServer = msg.sender;
    }

    function registerToken(
        bytes32 tokenHash,
        bytes32 userIdHash,
        uint64 expiry
    ) external onlyAuthServer {
        require(!tokens[tokenHash].isValid, "Token already exists");
        uint32 currentEpoch = userSecurityEpoch[userIdHash];
        tokens[tokenHash] = TokenInfo({
            expiry: expiry,
            userEpoch: currentEpoch,
            isValid: true
        });
        emit TokenRegistered(tokenHash, userIdHash, expiry, currentEpoch);
    }

    function batchRegisterTokens(
        bytes32[] calldata tokenHashes,
        bytes32[] calldata userIdHashes,
        uint64[] calldata expiries
    ) external onlyAuthServer {
        uint256 len = tokenHashes.length;
        require(len == userIdHashes.length && len == expiries.length, "Length mismatch");
        for (uint256 i = 0; i < len; ) {
            bytes32 tHash = tokenHashes[i];
            bytes32 uHash = userIdHashes[i];
            if (!tokens[tHash].isValid) {
                uint32 currentEpoch = userSecurityEpoch[uHash];
                tokens[tHash] = TokenInfo({
                    expiry: expiries[i],
                    userEpoch: currentEpoch,
                    isValid: true
                });
                emit TokenRegistered(tHash, uHash, expiries[i], currentEpoch);
            }
            unchecked {
                ++i;
            }
        }
    }

    function validateToken(bytes32 tokenHash, bytes32 userIdHash) external view returns (bool) {
        TokenInfo memory info = tokens[tokenHash];
        if (!info.isValid || block.timestamp >= info.expiry) {
            return false;
        }
        return info.userEpoch >= userSecurityEpoch[userIdHash];
    }

    function removeToken(bytes32 tokenHash) external onlyAuthServer {
        require(tokens[tokenHash].isValid, "Token does not exist");
        tokens[tokenHash].isValid = false;
        emit TokenRemoved(tokenHash, block.timestamp);
    }

    function revokeAllUserSessions(bytes32 userIdHash) external onlyAuthServer {
        uint32 nextEpoch;
        unchecked {
            nextEpoch = ++userSecurityEpoch[userIdHash];
        }
        emit UserCompromiseRevoked(userIdHash, nextEpoch, block.timestamp);
    }
}

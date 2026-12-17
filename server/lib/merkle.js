const { ethers } = require("ethers");

/**
 * Computes sorted-pair keccak256 hash matching Solidity RevocationRegistry.verifyMerkleProof.
 */
function hashPair(a, b) {
  const hexA = ethers.hexlify(a).toLowerCase();
  const hexB = ethers.hexlify(b).toLowerCase();
  const [left, right] = hexA <= hexB ? [hexA, hexB] : [hexB, hexA];
  return ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [left, right]);
}

/**
 * Builds a deterministic sorted-pair Merkle tree from an array of bytes32 leaves.
 * @param {string[]} leaves - Array of 0x-prefixed 32-byte hex strings
 * @returns {{ root: string, leaves: string[], layers: string[][] }}
 */
function buildMerkleTree(leaves) {
  if (!Array.isArray(leaves) || leaves.length === 0) {
    throw new Error("Merkle tree requires at least one leaf");
  }
  const normalized = leaves.map((l) => ethers.zeroPadValue(l, 32).toLowerCase());
  const layers = [normalized];

  while (layers[layers.length - 1].length > 1) {
    const prev = layers[layers.length - 1];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      if (i + 1 < prev.length) {
        next.push(hashPair(prev[i], prev[i + 1]));
      } else {
        // Odd node promoted cleanly (or paired with self? Wait: promoting odd node
        // means no sibling needed at that level, which matches Solidity loop!)
        next.push(prev[i]);
      }
    }
    layers.push(next);
  }

  return {
    root: layers[layers.length - 1][0],
    leaves: normalized,
    layers,
  };
}

/**
 * Generates an inclusion proof for a specific leaf (by value or index).
 * @param {{ layers: string[][], leaves: string[] }} tree
 * @param {string|number} leafOrIndex
 * @returns {string[]}
 */
function getMerkleProof(tree, leafOrIndex) {
  let idx =
    typeof leafOrIndex === "number"
      ? leafOrIndex
      : tree.leaves.indexOf(ethers.zeroPadValue(leafOrIndex, 32).toLowerCase());
  if (idx < 0 || idx >= tree.leaves.length) {
    throw new Error("Leaf not found in Merkle tree");
  }

  const proof = [];
  for (let level = 0; level < tree.layers.length - 1; level++) {
    const layer = tree.layers[level];
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    if (siblingIdx < layer.length) {
      proof.push(layer[siblingIdx]);
    }
    idx = Math.floor(idx / 2);
  }
  return proof;
}

/**
 * Verifies a sorted-pair Merkle proof off-chain (mirrors Solidity verifyMerkleProof).
 */
function verifyMerkleProofLocal(root, leaf, proof) {
  let computed = ethers.zeroPadValue(leaf, 32).toLowerCase();
  for (const elem of proof) {
    computed = hashPair(computed, elem);
  }
  return computed.toLowerCase() === ethers.zeroPadValue(root, 32).toLowerCase();
}

module.exports = {
  hashPair,
  buildMerkleTree,
  getMerkleProof,
  verifyMerkleProofLocal,
};

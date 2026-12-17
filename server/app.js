const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { ethers } = require("ethers");
const { EventSyncedCache } = require("./lib/revocationCache");
const { SignerPool } = require("./lib/signerPool");
const { MerkleBatcher } = require("./lib/merkleBatcher");

const DEFAULT_TENANT_ID = ethers.id("enterprise-lanl-tenant-1");

/**
 * Creates the unified 4-mode Express/JWT authentication server (M1, M2, M3, M4).
 *
 * Modes:
 *  - M1: Regular stateless JWT (no blockchain interaction).
 *  - M2: Register every login on-chain (TokenRegistryV2) and query blockchain on every /protected request.
 *  - M3: Register every login on-chain (TokenRegistryV2) and check event-synced local whitelist cache.
 *  - M4: Return JWT immediately on login (0 ms blockchain wait); periodically bundle newly issued
 *        tokens into a write-once Merkle root on RevocationRegistry; dispatch batched revocations
 *        in parallel across multiple authorized signers; check local revocation cache
 *        (Bloom Filter + Exact Map) fed by event listener.
 */
function createAuthApp({
  mode = "M4",
  jwtSecret = "bd-dlas-v3-local-jwt-secret",
  tokenTtlSec = 300,
  bcryptRounds = 4, // fast deterministic default for high-throughput benchmarks (configurable up to 10)
  provider = null,
  tokenRegistry = null,
  revocationRegistry = null,
  signers = [],
  tenantId = DEFAULT_TENANT_ID,
  degradedBehavior = "fail_closed_503", // 'fallback' | 'fail_closed_503'
  useMerkleBatching = true,
  useBloomFilter = true,
  useLocalCache = true,
  useMultiSigner = true,
  merkleBatchSize = 50,
  merkleFlushIntervalMs = 200,
  cachePollIntervalMs = 25,
  maxStalenessMs = 5000,
} = {}) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use(cookieParser());
  app.use(cors({ origin: true, credentials: true }));

  // In-memory credential store (username -> { passwordHash, tenantId })
  const users = new Map();

  // Active runtime configuration (switchable at runtime for M1-M4 & ablation toggles)
  const state = {
    mode,
    degradedBehavior,
    useMerkleBatching,
    useBloomFilter,
    useLocalCache,
    useMultiSigner,
    tenantId,
    tokenTtlSec,
  };

  // SignerPool & MerkleBatcher (for M4)
  let signerPool = null;
  let merkleBatcher = null;
  let cache = null;

  if (revocationRegistry && signers.length > 0) {
    signerPool = new SignerPool(signers, revocationRegistry);
    signerPool.setActiveSignerCount(useMultiSigner ? signers.length : 1);
    merkleBatcher = new MerkleBatcher({
      signerPool,
      tenantId,
      batchSize: merkleBatchSize,
      flushIntervalMs: merkleFlushIntervalMs,
      enabled: useMerkleBatching,
    });
  }

  if (provider && (tokenRegistry || revocationRegistry)) {
    cache = new EventSyncedCache({
      mode,
      provider,
      tokenRegistry,
      revocationRegistry,
      tenantId,
      useBloomFilter,
      useLocalCache,
      pollIntervalMs: cachePollIntervalMs,
      maxStalenessMs,
    });
  }

  // Serialized M2/M3 whitelist signer queue (single authServer EOA)
  let whitelistQueue = Promise.resolve();
  function runWhitelistTx(fn) {
    const p = whitelistQueue.then(fn);
    whitelistQueue = p.catch(() => {});
    return p;
  }

  function extractToken(req) {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith("Bearer ")) return auth.slice(7).trim();
    if (req.cookies && req.cookies.token) return req.cookies.token;
    if (req.body && req.body.token) return req.body.token;
    return null;
  }

  function hashToken(token) {
    return ethers.keccak256(ethers.toUtf8Bytes(token));
  }

  function hashUser(username) {
    return ethers.keccak256(ethers.toUtf8Bytes(username));
  }

  function configure(updates = {}) {
    if (updates.mode) {
      if (!["M1", "M2", "M3", "M4"].includes(updates.mode)) {
        throw new Error(`Invalid mode: ${updates.mode}`);
      }
      state.mode = updates.mode;
      if (cache) cache.mode = updates.mode;
    }
    if (updates.degradedBehavior) state.degradedBehavior = updates.degradedBehavior;
    if (typeof updates.useMerkleBatching === "boolean") {
      state.useMerkleBatching = updates.useMerkleBatching;
      if (merkleBatcher) merkleBatcher.setEnabled(updates.useMerkleBatching);
    }
    if (typeof updates.useBloomFilter === "boolean") {
      state.useBloomFilter = updates.useBloomFilter;
      if (cache) cache.setFeatureToggles({ useBloomFilter: updates.useBloomFilter });
    }
    if (typeof updates.useLocalCache === "boolean") {
      state.useLocalCache = updates.useLocalCache;
      if (cache) cache.setFeatureToggles({ useLocalCache: updates.useLocalCache });
    }
    if (typeof updates.useMultiSigner === "boolean") {
      state.useMultiSigner = updates.useMultiSigner;
      if (signerPool) {
        signerPool.setActiveSignerCount(
          updates.useMultiSigner ? signerPool.allSigners.length : 1
        );
      }
    }
    if (typeof updates.activeSigners === "number" && signerPool) {
      signerPool.setActiveSignerCount(updates.activeSigners);
    }
    if (typeof updates.merkleBatchSize === "number" && merkleBatcher) {
      merkleBatcher.batchSize = updates.merkleBatchSize;
    }
    if (typeof updates.merkleFlushIntervalMs === "number" && merkleBatcher) {
      merkleBatcher.flushIntervalMs = updates.merkleFlushIntervalMs;
    }
    return { ...state };
  }

  // ---------------------------------------------------------------------------
  // Routes
  // ---------------------------------------------------------------------------

  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      mode: state.mode,
      degradedBehavior: state.degradedBehavior,
      cacheHealthy: cache ? cache.isHealthy() : true,
      lastSyncedBlock: cache ? cache.lastSyncedBlock : null,
      toggles: {
        useMerkleBatching: state.useMerkleBatching,
        useBloomFilter: state.useBloomFilter,
        useLocalCache: state.useLocalCache,
        useMultiSigner: state.useMultiSigner,
      },
    });
  });

  app.post("/admin/mode", (req, res) => {
    try {
      const updated = configure(req.body || {});
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post("/signup", async (req, res) => {
    try {
      const { username, password } = req.body || {};
      if (!username || !password) {
        return res.status(400).json({ error: "username and password required" });
      }
      const passwordHash = await bcrypt.hash(password, bcryptRounds);
      users.set(username, { passwordHash, tenantId: state.tenantId });
      res.status(201).json({ ok: true, username });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/login", async (req, res) => {
    const t0 = performance.now();
    try {
      const { username, password, skipBcrypt = false } = req.body || {};
      if (!username) return res.status(400).json({ error: "username required" });

      const user = users.get(username);
      if (!user) return res.status(401).json({ error: "Invalid credentials" });

      if (!skipBcrypt) {
        const ok = await bcrypt.compare(password || "", user.passwordHash);
        if (!ok) return res.status(401).json({ error: "Invalid credentials" });
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const expSec = nowSec + state.tokenTtlSec;
      const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const token = jwt.sign(
        { sub: username, tenant: state.tenantId, jti: nonce, iat: nowSec, exp: expSec },
        jwtSecret,
        { algorithm: "HS256" }
      );
      const tHash = hashToken(token);
      const uHash = hashUser(username);

      let gasUsed = 0;
      let blockchainMs = 0;

      if (state.mode === "M1") {
        // Regular JWT: zero blockchain interaction
      } else if (state.mode === "M2" || state.mode === "M3") {
        // Register every login on-chain (blocking)
        const bc0 = performance.now();
        const receipt = await runWhitelistTx(async () => {
          const tx = await tokenRegistry.registerToken(tHash, uHash, expSec);
          return await tx.wait();
        });
        blockchainMs = performance.now() - bc0;
        gasUsed = Number(receipt.gasUsed);
        if (state.mode === "M3" && cache && cache.isHealthy()) {
          // Ensure event-synced cache catches the registration event
          await cache.syncOnce().catch(() => {});
        }
      } else if (state.mode === "M4") {
        // M4: Return JWT immediately with 0 ms blockchain wait when Merkle batching is enabled.
        // If Merkle batching is toggled OFF (ablation), anchor immediately.
        const bc0 = performance.now();
        if (merkleBatcher) {
          if (state.useMerkleBatching) {
            merkleBatcher.enqueueToken(tHash); // non-blocking!
          } else {
            const anchor = await merkleBatcher.enqueueToken(tHash);
            gasUsed = anchor ? anchor.gasUsed || 0 : 0;
            blockchainMs = performance.now() - bc0;
          }
        }
      }

      res.cookie("token", token, { httpOnly: true, sameSite: "lax" });
      res.json({
        token,
        tokenHash: tHash,
        expiry: expSec,
        mode: state.mode,
        gasUsed,
        blockchainMs: Number(blockchainMs.toFixed(3)),
        totalMs: Number((performance.now() - t0).toFixed(3)),
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.get("/protected", async (req, res) => {
    const t0 = performance.now();
    try {
      const token = extractToken(req);
      if (!token) return res.status(401).json({ error: "Missing token" });

      let decoded;
      try {
        decoded = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
      } catch (e) {
        return res.status(401).json({ error: "Invalid or expired JWT" });
      }

      const tHash = hashToken(token);
      const uHash = hashUser(decoded.sub);

      if (state.mode === "M1") {
        return res.json({
          access: "granted",
          user: decoded.sub,
          mode: "M1",
          totalMs: Number((performance.now() - t0).toFixed(3)),
        });
      }

      if (state.mode === "M2") {
        if (cache && cache.rpcOutageSimulated) {
          return res.status(503).json({ error: "RPC unavailable (M2 fail-closed)" });
        }
        const valid = await tokenRegistry.validateToken(tHash, uHash);
        if (!valid) return res.status(401).json({ error: "Token invalid on-chain (M2)" });
        return res.json({
          access: "granted",
          user: decoded.sub,
          mode: "M2",
          totalMs: Number((performance.now() - t0).toFixed(3)),
        });
      }

      if (state.mode === "M3") {
        if (!cache || !cache.isHealthy()) {
          if (state.degradedBehavior === "fail_closed_503") {
            return res.status(503).json({ error: "Event cache unhealthy (M3 fail-closed)" });
          }
          if (cache && cache.rpcOutageSimulated) {
            return res.status(503).json({ error: "RPC unavailable during M3 fallback" });
          }
          const validRpc = await tokenRegistry.validateToken(tHash, uHash);
          if (!validRpc) return res.status(401).json({ error: "Token invalid on-chain (M3 fallback)" });
        } else {
          const validCache = cache.isTokenValidM3(tHash, uHash);
          if (!validCache) return res.status(401).json({ error: "Token invalid in cache (M3)" });
        }
        return res.json({
          access: "granted",
          user: decoded.sub,
          mode: "M3",
          totalMs: Number((performance.now() - t0).toFixed(3)),
        });
      }

      if (state.mode === "M4") {
        const revoked = await cache.isTokenRevokedM4(tHash, {
          degradedBehavior: state.degradedBehavior,
        });
        if (revoked) {
          return res.status(401).json({ error: "Token revoked (M4)" });
        }
        return res.json({
          access: "granted",
          user: decoded.sub,
          mode: "M4",
          totalMs: Number((performance.now() - t0).toFixed(3)),
        });
      }

      return res.status(400).json({ error: `Unknown mode ${state.mode}` });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post("/revoke", async (req, res) => {
    const t0 = performance.now();
    try {
      const token = extractToken(req);
      let tHash = req.body && req.body.tokenHash;
      let expiry = req.body && req.body.expiry;

      if (!tHash && token) {
        tHash = hashToken(token);
        const dec = jwt.decode(token);
        expiry = dec && dec.exp ? dec.exp : Math.floor(Date.now() / 1000) + state.tokenTtlSec;
      }
      if (!tHash) return res.status(400).json({ error: "token or tokenHash required" });
      expiry = expiry || Math.floor(Date.now() / 1000) + state.tokenTtlSec;

      let gasUsed = 0;

      if (state.mode === "M1") {
        return res.json({ ok: true, mode: "M1", note: "Stateless JWT has no server-side revocation" });
      } else if (state.mode === "M2" || state.mode === "M3") {
        const receipt = await runWhitelistTx(async () => {
          const tx = await tokenRegistry.removeToken(tHash);
          return await tx.wait();
        });
        gasUsed = Number(receipt.gasUsed);
      } else if (state.mode === "M4") {
        const receipt = await signerPool.execute(async (contract) => {
          const tx = await contract.revokeToken(state.tenantId, tHash, expiry);
          return await tx.wait();
        });
        gasUsed = Number(receipt.gasUsed);
      }

      res.json({
        ok: true,
        mode: state.mode,
        tokenHash: tHash,
        gasUsed,
        totalMs: Number((performance.now() - t0).toFixed(3)),
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post("/revoke/batch", async (req, res) => {
    const t0 = performance.now();
    try {
      const { items = [], batchSize = 50 } = req.body || {};
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "items array required" });
      }

      if (state.mode !== "M4") {
        return res.status(400).json({ error: "/revoke/batch is supported in M4 mode" });
      }

      // Split into chunks of batchSize and dispatch in parallel across SignerPool
      const chunks = [];
      for (let i = 0; i < items.length; i += batchSize) {
        chunks.push(items.slice(i, i + batchSize));
      }

      const receipts = await Promise.all(
        chunks.map((chunk) =>
          signerPool.execute(async (contract) => {
            const hashes = chunk.map((it) => it.tokenHash);
            const expiries = chunk.map((it) => it.expiry);
            const tx = await contract.batchRevoke(state.tenantId, hashes, expiries);
            return await tx.wait();
          })
        )
      );

      const totalGas = receipts.reduce((acc, r) => acc + Number(r.gasUsed), 0);
      res.json({
        ok: true,
        revokedCount: items.length,
        txCount: receipts.length,
        totalGas,
        gasPerRevocation: Number((totalGas / items.length).toFixed(2)),
        totalMs: Number((performance.now() - t0).toFixed(3)),
      });
    } catch (err) {
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });

  app.post("/admin/cleanup", async (req, res) => {
    try {
      const { tokenHashes = [] } = req.body || {};
      if (!revocationRegistry || !signerPool) {
        return res.status(400).json({ error: "RevocationRegistry not configured" });
      }
      const receipt = await signerPool.execute(async (contract) => {
        const tx = await contract.cleanupExpired(state.tenantId, tokenHashes);
        return await tx.wait();
      });
      res.json({ ok: true, gasUsed: Number(receipt.gasUsed) });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/metrics", (req, res) => {
    res.json({
      mode: state.mode,
      usersCount: users.size,
      cacheStats: cache ? cache.stats : null,
      bloomStats: cache ? cache.bloom.getStats() : null,
      merkleStats: merkleBatcher ? merkleBatcher.getStats() : null,
      signerPoolStats: signerPool ? signerPool.getStats() : null,
    });
  });

  return {
    app,
    state,
    users,
    cache,
    signerPool,
    merkleBatcher,
    configure,
    startBackgroundWorkers: async () => {
      if (cache) {
        await cache.syncOnce().catch(() => {});
        cache.start();
      }
      if (merkleBatcher) merkleBatcher.start();
    },
    stopBackgroundWorkers: () => {
      if (cache) cache.stop();
      if (merkleBatcher) merkleBatcher.stop();
    },
  };
}

module.exports = { createAuthApp, DEFAULT_TENANT_ID };

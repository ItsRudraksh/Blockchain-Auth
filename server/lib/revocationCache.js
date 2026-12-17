const { BloomFilter } = require("./bloomFilter");

/**
 * Event-synced cache supporting:
 *  - Mode M3: Whitelist cache synced from TokenRegistryV2 events
 *  - Mode M4: Revocation cache (BloomFilter + Exact Map) synced from RevocationRegistry events
 * Includes listener lifecycle (start/stop/resync) and RPC outage / staleness simulation
 * for fail-closed (HTTP 503) and chaos recovery benchmarks.
 */
class EventSyncedCache {
  constructor({
    mode = "M4",
    provider,
    tokenRegistry = null,
    revocationRegistry = null,
    tenantId = null,
    useBloomFilter = true,
    useLocalCache = true,
    bloomSizeBits = 65536,
    bloomHashes = 5,
    pollIntervalMs = 50,
    maxStalenessMs = 5000,
  }) {
    this.mode = mode;
    this.provider = provider;
    this.tokenRegistry = tokenRegistry;
    this.revocationRegistry = revocationRegistry;
    this.tenantId = tenantId;
    this.useBloomFilter = useBloomFilter;
    this.useLocalCache = useLocalCache;
    this.pollIntervalMs = pollIntervalMs;
    this.maxStalenessMs = maxStalenessMs;

    // M3 whitelist cache: tokenHash -> { userIdHash, expiry, epoch, isValid }
    this.whitelistMap = new Map();
    this.userEpochs = new Map();

    // M4 revocation cache: BloomFilter + Exact Map (tokenHash -> expirySec)
    this.bloom = new BloomFilter(bloomSizeBits, bloomHashes);
    this.revocationMap = new Map();

    // Sync state & telemetry
    this.lastSyncedBlock = -1;
    this.lastSyncTimestamp = 0;
    this.isRunning = false;
    this.rpcOutageSimulated = false;
    this.listenerKilled = false;
    this.pollTimer = null;
    this.syncInFlight = false;

    this.stats = {
      bloomNegatives: 0,
      bloomPositives: 0,
      bloomFalsePositives: 0,
      exactHits: 0,
      rpcFallbacks: 0,
      resyncCount: 0,
      eventsProcessed: 0,
    };
  }

  setFeatureToggles({ useBloomFilter, useLocalCache } = {}) {
    if (typeof useBloomFilter === "boolean") this.useBloomFilter = useBloomFilter;
    if (typeof useLocalCache === "boolean") this.useLocalCache = useLocalCache;
  }

  simulateRpcOutage(active) {
    this.rpcOutageSimulated = Boolean(active);
  }

  killListener() {
    this.listenerKilled = true;
    this.stop();
  }

  async restartListener() {
    this.listenerKilled = false;
    const t0 = performance.now();
    await this.syncOnce();
    const recoveryMs = performance.now() - t0;
    this.start();
    return recoveryMs;
  }

  isHealthy() {
    if (this.rpcOutageSimulated || this.listenerKilled) return false;
    if (this.lastSyncTimestamp === 0) return false;
    return Date.now() - this.lastSyncTimestamp <= this.maxStalenessMs;
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.pollTimer = setInterval(() => {
      if (!this.syncInFlight && !this.listenerKilled && !this.rpcOutageSimulated) {
        this.syncOnce().catch(() => {});
      }
    }, this.pollIntervalMs);
    if (this.pollTimer.unref) this.pollTimer.unref();
  }

  stop() {
    this.isRunning = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /**
   * Pulls all events from (lastSyncedBlock + 1) up to latest block.
   * Safe to call manually after restart or on-demand resync.
   */
  async syncOnce() {
    if (this.rpcOutageSimulated) {
      throw new Error("Simulated RPC outage");
    }
    if (this._syncPromise) return await this._syncPromise;
    this.syncInFlight = true;
    this._syncPromise = (async () => {
    try {
      const hexBlock = await this.provider.send("eth_blockNumber", []);
      const latestBlock = parseInt(hexBlock, 16);
      const fromBlock = this.lastSyncedBlock < 0 ? 0 : this.lastSyncedBlock + 1;
      if (fromBlock > latestBlock) {
        this.lastSyncTimestamp = Date.now();
        return { events: 0, latestBlock };
      }

      let processed = 0;

      if (this.tokenRegistry) {
        const regLogs = await this.tokenRegistry.queryFilter(
          this.tokenRegistry.filters.TokenRegistered(),
          fromBlock,
          latestBlock
        );
        for (const ev of regLogs) {
          const [tokenHash, userIdHash, expiry, epoch] = ev.args;
          this.whitelistMap.set(tokenHash.toLowerCase(), {
            userIdHash: userIdHash.toLowerCase(),
            expiry: Number(expiry),
            epoch: Number(epoch),
            isValid: true,
          });
          processed++;
        }

        const remLogs = await this.tokenRegistry.queryFilter(
          this.tokenRegistry.filters.TokenRemoved(),
          fromBlock,
          latestBlock
        );
        for (const ev of remLogs) {
          const [tokenHash] = ev.args;
          const key = tokenHash.toLowerCase();
          const entry = this.whitelistMap.get(key);
          if (entry) entry.isValid = false;
          processed++;
        }

        const epLogs = await this.tokenRegistry.queryFilter(
          this.tokenRegistry.filters.UserCompromiseRevoked(),
          fromBlock,
          latestBlock
        );
        for (const ev of epLogs) {
          const [userIdHash, newEpoch] = ev.args;
          this.userEpochs.set(userIdHash.toLowerCase(), Number(newEpoch));
          processed++;
        }
      }

      if (this.revocationRegistry) {
        const singleLogs = await this.revocationRegistry.queryFilter(
          this.revocationRegistry.filters.TokenRevoked(this.tenantId || null),
          fromBlock,
          latestBlock
        );
        for (const ev of singleLogs) {
          const [, tokenHash, expiry] = ev.args;
          const key = tokenHash.toLowerCase();
          this.revocationMap.set(key, Number(expiry));
          this.bloom.add(key);
          processed++;
        }

        const batchLogs = await this.revocationRegistry.queryFilter(
          this.revocationRegistry.filters.TokensBatchRevoked(this.tenantId || null),
          fromBlock,
          latestBlock
        );
        for (const ev of batchLogs) {
          const [, tokenHashes, expiries] = ev.args;
          for (let i = 0; i < tokenHashes.length; i++) {
            const key = tokenHashes[i].toLowerCase();
            this.revocationMap.set(key, Number(expiries[i]));
            this.bloom.add(key);
          }
          processed += tokenHashes.length;
        }

        const cleanLogs = await this.revocationRegistry.queryFilter(
          this.revocationRegistry.filters.ExpiredRevocationsCleaned(this.tenantId || null),
          fromBlock,
          latestBlock
        );
        if (cleanLogs.length > 0) {
          const nowSec = Math.floor(Date.now() / 1000);
          for (const [k, exp] of this.revocationMap.entries()) {
            if (exp <= nowSec) this.revocationMap.delete(k);
          }
          this.bloom.rebuild(this.revocationMap.keys());
          processed += cleanLogs.length;
        }
      }

      this.lastSyncedBlock = latestBlock;
      this.lastSyncTimestamp = Date.now();
      this.stats.eventsProcessed += processed;
      this.stats.resyncCount += 1;
      return { events: processed, latestBlock };
    } finally {
      this.syncInFlight = false;
      this._syncPromise = null;
    }
    })();
    return await this._syncPromise;
  }

  /**
   * M3 Whitelist validation via event-synced local cache.
   */
  isTokenValidM3(tokenHash, userIdHash, nowSec = Math.floor(Date.now() / 1000)) {
    const key = tokenHash.toLowerCase();
    const uKey = userIdHash.toLowerCase();
    const entry = this.whitelistMap.get(key);
    if (!entry || !entry.isValid || nowSec >= entry.expiry) return false;
    const minEpoch = this.userEpochs.get(uKey) || 0;
    return entry.epoch >= minEpoch;
  }

  /**
   * M4 Revocation check:
   *  - If useLocalCache=false -> caller falls back to direct RPC isRevoked().
   *  - If useBloomFilter=true -> check Bloom first; if false => definitely not revoked (O(1)).
   *    If true => confirm in Exact Map (eliminates false positives).
   *  - If useBloomFilter=false -> check Exact Map directly.
   */
  async isTokenRevokedM4(tokenHash, { degradedBehavior = "fail_closed_503", nowSec = Math.floor(Date.now() / 1000) } = {}) {
    const key = tokenHash.toLowerCase();

    // If degraded (RPC outage or killed listener)
    if (!this.isHealthy()) {
      if (degradedBehavior === "fail_closed_503") {
        const err = new Error("Revocation cache unhealthy or RPC unavailable (fail-closed)");
        err.statusCode = 503;
        throw err;
      }
      // Fallback mode: attempt direct RPC query; if RPC is also down, still fail closed 503
      if (this.rpcOutageSimulated) {
        const err = new Error("RPC outage during fallback revocation check");
        err.statusCode = 503;
        throw err;
      }
      this.stats.rpcFallbacks += 1;
      return await this.revocationRegistry.isRevoked(this.tenantId, key);
    }

    if (!this.useLocalCache) {
      if (this.rpcOutageSimulated) {
        const err = new Error("RPC outage (local cache disabled)");
        err.statusCode = 503;
        throw err;
      }
      this.stats.rpcFallbacks += 1;
      return await this.revocationRegistry.isRevoked(this.tenantId, key);
    }

    if (this.useBloomFilter) {
      if (!this.bloom.mightContain(key)) {
        this.stats.bloomNegatives += 1;
        return false;
      }
      this.stats.bloomPositives += 1;
      const exp = this.revocationMap.get(key);
      if (exp === undefined) {
        this.stats.bloomFalsePositives += 1;
        return false;
      }
      this.stats.exactHits += 1;
      return exp > nowSec;
    }

    // Exact map only (Bloom disabled)
    const exp = this.revocationMap.get(key);
    if (exp !== undefined && exp > nowSec) {
      this.stats.exactHits += 1;
      return true;
    }
    return false;
  }
}

module.exports = { EventSyncedCache };

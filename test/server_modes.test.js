const assert = require("assert");
const http = require("http");
const { ethers } = require("ethers");
const ganache = require("ganache");
const { createAuthApp, DEFAULT_TENANT_ID } = require("../server/app");
const TokenRegistryV2Artifact = require("../server/TokenRegistryV2.json");
const RevocationRegistryArtifact = require("../server/RevocationRegistry.json");

async function reqJson(baseUrl, method, path, { body, token } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe("Express Server: 4 Switchable Modes (M1, M2, M3, M4)", function () {
  this.timeout(30000);

  let ganacheProvider, provider, signers, tokenRegistry, revRegistry;
  let instance, server, baseUrl;

  before(async () => {
    ganacheProvider = ganache.provider({
      logging: { quiet: true },
      chain: { chainId: 31337, hardfork: "london" },
      wallet: { totalAccounts: 6, defaultBalance: 1000 },
      miner: { blockGasLimit: 30_000_000 },
    });
    provider = new ethers.BrowserProvider(ganacheProvider);
    signers = await Promise.all([0, 1, 2, 3].map((i) => provider.getSigner(i)));

    const tFactory = new ethers.ContractFactory(
      TokenRegistryV2Artifact.abi,
      TokenRegistryV2Artifact.bytecode,
      signers[0]
    );
    tokenRegistry = await tFactory.deploy();
    await tokenRegistry.waitForDeployment();

    const rFactory = new ethers.ContractFactory(
      RevocationRegistryArtifact.abi,
      RevocationRegistryArtifact.bytecode,
      signers[0]
    );
    revRegistry = await rFactory.deploy();
    await revRegistry.waitForDeployment();

    const addrs = await Promise.all(signers.map((s) => s.getAddress()));
    await (await revRegistry.grantTenantSignersBatch(DEFAULT_TENANT_ID, addrs)).wait();

    instance = createAuthApp({
      mode: "M1",
      provider,
      tokenRegistry,
      revocationRegistry: revRegistry,
      signers,
      tenantId: DEFAULT_TENANT_ID,
      cachePollIntervalMs: 30,
      merkleBatchSize: 5,
      merkleFlushIntervalMs: 100,
    });
    await instance.startBackgroundWorkers();

    server = http.createServer(instance.app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    await reqJson(baseUrl, "POST", "/signup", {
      body: { username: "U748@DOM1", password: "lanl-password" },
    });
  });

  after(async () => {
    instance.stopBackgroundWorkers();
    await new Promise((resolve) => server.close(resolve));
    if (ganacheProvider && ganacheProvider.disconnect) {
      await ganacheProvider.disconnect();
    }
  });

  for (const mode of ["M1", "M2", "M3", "M4"]) {
    it(`handles login, protected access, and revocation cleanly in mode ${mode}`, async () => {
      const sw = await reqJson(baseUrl, "POST", "/admin/mode", { body: { mode } });
      assert.strictEqual(sw.status, 200);
      assert.strictEqual(sw.data.config.mode, mode);

      const login = await reqJson(baseUrl, "POST", "/login", {
        body: { username: "U748@DOM1", password: "lanl-password" },
      });
      assert.strictEqual(login.status, 200);
      assert.ok(login.data.token);

      if (mode === "M4") {
        assert.strictEqual(login.data.blockchainMs, 0);
        assert.strictEqual(login.data.gasUsed, 0);
      }

      const prot = await reqJson(baseUrl, "GET", "/protected", { token: login.data.token });
      assert.strictEqual(prot.status, 200);
      assert.strictEqual(prot.data.access, "granted");

      const rev = await reqJson(baseUrl, "POST", "/revoke", { token: login.data.token });
      assert.strictEqual(rev.status, 200);

      if (mode !== "M1") {
        await instance.cache.syncOnce();
        const afterRev = await reqJson(baseUrl, "GET", "/protected", { token: login.data.token });
        assert.strictEqual(afterRev.status, 401);
      }
    });
  }

  it("returns HTTP 503 fail-closed in M4 during simulated RPC outage", async () => {
    await reqJson(baseUrl, "POST", "/admin/mode", {
      body: { mode: "M4", degradedBehavior: "fail_closed_503" },
    });
    const login = await reqJson(baseUrl, "POST", "/login", {
      body: { username: "U748@DOM1", password: "lanl-password" },
    });

    instance.cache.simulateRpcOutage(true);
    const degraded = await reqJson(baseUrl, "GET", "/protected", { token: login.data.token });
    assert.strictEqual(degraded.status, 503);

    instance.cache.simulateRpcOutage(false);
    await instance.cache.syncOnce();
    const recovered = await reqJson(baseUrl, "GET", "/protected", { token: login.data.token });
    assert.strictEqual(recovered.status, 200);
  });
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";

// Real Tauri app against real PostgreSQL, MongoDB and RabbitMQ servers in throwaway Docker containers,
// a stand-in Rancher API on loopback, and the real OS keychain. No mocks in the app.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `connectors-${Date.now()}`);
// Leading and trailing spaces are part of the password: the keychain must keep them.
const PG_PASSWORD = "  pg-ro-Secret 4711 ";
const RABBIT_PASSWORD = "rabbit-Secret-0815";
const RANCHER_TOKEN = "token-x7k2p:rancherSecretValue";
// Containers belong to this run only: unique names, an ownership label, random loopback ports.
const RUN = `${process.pid}-${Date.now()}`;
const LABEL = `stratum.e2e.run=${RUN}`;
const CONTAINERS = { pg: `stratum-e2e-${RUN}-pg`, mongo: `stratum-e2e-${RUN}-mongo`, rabbit: `stratum-e2e-${RUN}-rabbit` };
const PORTS = { pg: 0, mongo: 0, rabbit: 0 };
const errors: string[] = [];
let docker = false;
let rancher: Server;
let rancherUrl = "";
const rancherHeads: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", input: "", stdio: ["pipe", "pipe", "pipe"] });
const removeContainers = () => {
  const ours = sh("docker", ["ps", "-aq", "--filter", `label=${LABEL}`]).split(/\s+/).filter(Boolean);
  if (ours.length) sh("docker", ["rm", "-f", ...ours]);
};
function startContainer(key: keyof typeof CONTAINERS, port: number, options: string[], image: string, command: string[]) {
  sh("docker", ["run", "-d", "--name", CONTAINERS[key], "--label", LABEL, "-p", `127.0.0.1::${port}`, ...options, image, ...command]);
  PORTS[key] = Number(sh("docker", ["port", CONTAINERS[key], `${port}/tcp`]).trim().split("\n")[0].split(":").pop());
}
const until = async (what: string, check: () => boolean | Promise<boolean>) => expect.poll(async () => { try { return await check(); } catch { return false; } }, { message: what, timeout: 120_000, intervals: [1000] }).toBe(true);

async function startServers() {
  startContainer("pg", 5432, ["-e", "POSTGRES_PASSWORD=admin-only"], "postgres:17", []);
  startContainer("mongo", 27017, [], "mongo:8.0", ["--replSet", "rs0", "--bind_ip_all"]);
  startContainer("rabbit", 15672, ["-e", "RABBITMQ_DEFAULT_USER=monitor", "-e", `RABBITMQ_DEFAULT_PASS=${RABBIT_PASSWORD}`], "rabbitmq:3.13-management-alpine", []);

  // PostgreSQL: a least-privilege monitoring role and an application database.
  const psql = (sql: string) => sh("docker", ["exec", CONTAINERS.pg, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql]);
  await until("postgres pronto", () => (psql("SELECT 1"), true));
  psql(`CREATE ROLE stratum_ro LOGIN PASSWORD '${PG_PASSWORD}' IN ROLE pg_monitor`);
  psql("CREATE DATABASE orders");

  // MongoDB: single-member replica set.
  await until("mongo pronto", () => sh("docker", ["exec", CONTAINERS.mongo, "mongosh", "--quiet", "--eval",
    "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }] }).ok }"]).trim() === "1");
  await until("mongo primario", () => sh("docker", ["exec", CONTAINERS.mongo, "mongosh", "--quiet", "--eval", "db.hello().isWritablePrimary"]).trim() === "true");
  sh("docker", ["exec", CONTAINERS.mongo, "mongosh", "--quiet", "shop", "--eval", "db.orders.insertOne({ total: 10 })"]);

  // RabbitMQ: a durable queue with a backlog and no consumer, and no dead-letter exchange.
  const api = `http://127.0.0.1:${PORTS.rabbit}/api`;
  const auth = { authorization: `Basic ${Buffer.from(`monitor:${RABBIT_PASSWORD}`).toString("base64")}`, "content-type": "application/json" };
  await until("rabbitmq pronto", async () => (await fetch(`${api}/overview`, { headers: auth })).ok);
  await fetch(`${api}/queues/%2F/orders`, { method: "PUT", headers: auth, body: JSON.stringify({ durable: true }) });
  for (let batch = 0; batch < 11; batch++) {
    await Promise.all(Array.from({ length: 100 }, (_, i) => fetch(`${api}/exchanges/%2F/amq.default/publish`, { method: "POST", headers: auth,
      body: JSON.stringify({ routing_key: "orders", payload: `order ${batch * 100 + i}`, payload_encoding: "string", properties: {} }) })));
  }
  await until("backlog visibile", async () => ((await (await fetch(`${api}/queues/%2F/orders`, { headers: auth })).json()).messages ?? 0) > 1000);
}

test.beforeAll(async () => {
  test.setTimeout(6 * 60_000);
  await expect.poll(async () => {
    try { return (await fetch("http://127.0.0.1:9228/json/version")).ok; } catch { return false; }
  }, { timeout: 30_000 }).toBe(true);
  browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
  await expect.poll(() => browser.contexts()[0]?.pages().length ?? 0).toBeGreaterThan(0);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForLoadState("domcontentloaded");
  await mkdir(root, { recursive: true });
  await invoke("workspace_create", { path: root, name: "Connettori v0.9 smoke", kind: "company", starter: false });
  await page.reload();

  // Only a missing Docker skips the database tests; with Docker up, any setup failure fails the suite.
  try {
    sh("docker", ["version", "--format", "{{.Server.Version}}"]);
    docker = true;
  } catch (e) {
    console.warn(`Docker non disponibile, test sui database saltati: ${e}`);
  }
  if (docker) await startServers();

  rancher = createServer((req, res) => {
    rancherHeads.push(`${req.method} ${req.url} ${req.headers.authorization ?? ""}`);
    if (req.headers.authorization !== `Bearer ${RANCHER_TOKEN}`) return res.writeHead(401).end();
    const json = (v: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    const url = req.url ?? "";
    if (url === "/v3/settings/server-version") return json({ value: "v2.12.1" });
    if (url.startsWith("/v3/clusters")) return json({ data: [
      { id: "local", name: "local", state: "active", provider: "k3s", version: { gitVersion: "v1.33.4+k3s1" }, nodeCount: 1, caCert: "RANCHER-CA-SECRET" },
      { id: "c-m-abc", name: "shop-prod", state: "unavailable", driver: "EKS", version: { gitVersion: "v1.32.5-eks" }, nodeCount: 6 },
    ] });
    if (url.startsWith("/v3/projects")) return json({ data: [{ clusterId: "c-m-abc" }, { clusterId: "c-m-abc" }, { clusterId: "local" }] });
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => rancher.listen(0, "127.0.0.1", resolve));
  const address = rancher.address();
  rancherUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  await page.getByRole("button", { name: "Live Discovery", exact: true }).click();
});
test.afterAll(async () => {
  if (docker) removeContainers();
  rancher?.close();
  await browser?.close();
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

const form = () => page.getByRole("form", { name: "Connessione" });
const importer = () => page.getByRole("region", { name: "Import nell'inventario" });
const findings = () => page.getByRole("region", { name: "Rilievi di configurazione" });
const run = () => page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
async function newConnection(type: string, id: string, environment: string) {
  await page.getByRole("button", { name: `+ ${type}`, exact: true }).click();
  await form().getByLabel("Id").fill(id);
  await form().getByLabel("Ambiente").selectOption(environment);
}
const save = () => form().getByRole("button", { name: "Salva connessione" }).click();
// Without Docker nothing is imported, so inventory/ may not exist yet.
const allText = async (dir: string) => {
  const files = await readdir(path.join(root, dir)).catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" && !docker ? [] : Promise.reject(e)));
  return (await Promise.all(files.map((f) => readFile(path.join(root, dir, f), "utf8")))).join("\n");
};

test("refuses credentials in clear and in connection strings", async () => {
  await newConnection("PostgreSQL", "pg-remote", "prod");
  await form().getByLabel("Host").fill("db.example.com");
  await form().getByLabel("Utente").fill("stratum_ro");
  await form().getByLabel("TLS").selectOption("disable");
  await save();
  await expect(form().getByRole("alert")).toContainText("TLS disattivato solo verso questo computer");
  await form().getByRole("button", { name: "Annulla" }).click();

  await newConnection("MongoDB", "mongo-bad", "prod");
  await form().getByLabel("Connection string").fill("mongodb://admin:hunter2@db.example.com:27017");
  await save();
  await expect(form().getByRole("alert")).toContainText("credenziali");
  await form().getByRole("button", { name: "Annulla" }).click();
});

test("reads PostgreSQL with a least-privilege role and imports it", async () => {
  test.skip(!docker, "Docker non disponibile");
  await newConnection("PostgreSQL", "pg-local", "prod");
  await form().getByLabel("Descrizione").fill("PostgreSQL ordini");
  await form().getByLabel("Host").fill("127.0.0.1");
  await form().getByLabel("Porta").fill(String(PORTS.pg));
  await form().getByLabel("TLS").selectOption("disable");
  await form().getByLabel("Utente").fill("stratum_ro");
  await form().getByLabel("Password").fill(PG_PASSWORD);
  await save();
  await expect(page.getByText("password nel portachiavi")).toBeVisible();

  await run();
  await expect(importer()).toContainText(`PostgreSQL 127.0.0.1:${PORTS.pg}`, { timeout: 60_000 });
  await expect(page.getByText(/PostgreSQL 17\.\d+ · 127\.0\.0\.1/)).toBeVisible();
  await expect(findings()).toContainText("archive_mode off");
  await expect(findings()).toContainText("primario senza repliche");
  await importer().getByRole("combobox").first().selectOption("critical");
  await importer().getByRole("button", { name: "Importa selezionati (1)" }).click();
  await expect(importer().getByRole("status")).toContainText("1 asset salvati.");
  await page.screenshot({ path: ".test-artifacts/discovery-postgres.png" });

  const asset = await readFile(path.join(root, "inventory", `pg-127-0-0-1-${PORTS.pg}.md`), "utf8");
  expect(asset).toContain("asset_type: database");
  expect(asset).toContain("criticality: critical");
  expect(asset).toContain(`source_ref: pg:127.0.0.1:${PORTS.pg}`);
  expect(asset).toMatch(/version: '?17\.\d+'?/);
  expect(asset).toContain("orders (");
});

test("reads a MongoDB replica set and RabbitMQ with keychain passwords", async () => {
  test.skip(!docker, "Docker non disponibile");
  await newConnection("MongoDB", "mongo-local", "prod");
  await form().getByLabel("Connection string").fill(`mongodb://127.0.0.1:${PORTS.mongo}/?directConnection=true`);
  await save();
  await run();
  await expect(importer()).toContainText("MongoDB rs0", { timeout: 60_000 });
  await expect(page.getByText(/MongoDB 8\.0\.\d+ · replica-set rs0/)).toBeVisible();
  await expect(findings()).toContainText("replica set con 1 membri votanti");
  await importer().getByRole("button", { name: "Importa selezionati (1)" }).click();
  await expect(importer().getByRole("status")).toContainText("1 asset salvati.");
  expect(await readFile(path.join(root, "inventory", `mongo-127-0-0-1-${PORTS.mongo}-rs0.md`), "utf8")).toContain("source_ref: mongo:127.0.0.1:");

  await newConnection("RabbitMQ", "rabbit-local", "prod");
  await form().getByLabel("URL della Management API").fill(`http://127.0.0.1:${PORTS.rabbit}`);
  await form().getByLabel("Utente").fill("monitor");
  await form().getByLabel("Password").fill(RABBIT_PASSWORD);
  await save();
  await run();
  await expect(importer()).toContainText("RabbitMQ rabbit@", { timeout: 60_000 });
  await expect(findings()).toContainText("messaggi in coda senza consumer");
  await expect(findings()).toContainText("nessuna dead-letter exchange");
  await expect(findings()).toContainText("broker a nodo singolo");
  await page.screenshot({ path: ".test-artifacts/discovery-rabbitmq.png" });
});

test("reads Rancher clusters and reports AWS without its CLI", async () => {
  await newConnection("Rancher", "rancher", "prod");
  await form().getByLabel("URL del server").fill(rancherUrl);
  await form().getByLabel("API token").fill(RANCHER_TOKEN);
  await save();
  await run();
  await expect(importer()).toContainText("shop-prod", { timeout: 30_000 });
  await expect(importer()).toContainText("2 progetti");
  await expect(findings()).toContainText("cluster shop-prod in stato unavailable");
  expect(rancherHeads.length).toBe(3);
  expect(rancherHeads.every((h) => h.startsWith("GET ") && h.endsWith(`Bearer ${RANCHER_TOKEN}`))).toBe(true);

  await newConnection("AWS", "aws-prod", "prod");
  await form().getByLabel("Profilo AWS CLI").fill("stratum-e2e-missing");
  await form().getByLabel("Regioni").fill("eu-west-1");
  await save();
  await run();
  // With no CLI (or no such profile) the run fails clearly and stores nothing.
  await expect(page.getByRole("alert")).toContainText(/aws/i, { timeout: 60_000 });
  const stored = await readdir(path.join(root, "discovery"));
  expect(stored).not.toContain("aws-prod.json");
});

test("keeps secrets out of the workspace and the audit, and out of the keychain once deleted", async () => {
  const workspace = [await readFile(path.join(root, "discovery", "connections.yaml"), "utf8"), await allText("discovery"), await allText("audit"), await allText("inventory")].join("\n");
  for (const secret of [PG_PASSWORD.trim(), RABBIT_PASSWORD, RANCHER_TOKEN, "rancherSecretValue", "RANCHER-CA-SECRET", "admin-only"]) expect(workspace).not.toContain(secret);
  const audit = await allText("audit");
  if (docker) {
    expect(audit).toContain("SELECT pg_settings");
    expect(audit).toContain("mongodb listDatabases");
    expect(audit).toContain("GET /api/queues");
  }
  expect(audit).toContain("GET /v3/clusters");

  if (docker) {
    await page.getByRole("button", { name: "Quality & Reliability", exact: true }).click();
    const row = page.getByRole("table", { name: "Qualità per asset" }).locator("tr", { hasText: `PostgreSQL 127.0.0.1:${PORTS.pg}` });
    await expect(row).toContainText("avvisi live");
    await page.getByRole("button", { name: "Live Discovery", exact: true }).click();
  }

  const ids = (await invoke<{ id: string; type: string }[]>("discovery_connections")).map((c) => [c.id, c.type] as const);
  for (const [id] of ids) await invoke("discovery_connection_delete", { id });
  // Same ids again without secrets: no keychain entry survived the deletion.
  for (const [id, type] of ids.filter(([, t]) => t === "rancher")) {
    await invoke("discovery_connection_save", { connection: { id, type, url: rancherUrl, environment: "prod" }, token: null });
    expect((await invoke<{ id: string; token: boolean }[]>("discovery_connections")).find((c) => c.id === id)?.token).toBe(false);
    await invoke("discovery_connection_delete", { id });
  }
  expect(errors).toEqual([]);
});

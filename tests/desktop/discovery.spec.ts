import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";

// Real Tauri app, real kubectl against the kind lab cluster (through a test-only kubeconfig set by
// scripts/test-desktop.ps1), real OS keychain, and a stand-in SonarQube on loopback. No mocks in the app.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `discovery-${Date.now()}`);
const kubeconfig = path.resolve(".test-artifacts", "kubeconfig");
const NS = "discovery-demo";
const SECRET = "fixture-secret-value-0xC0FFEE";
const TOKEN = "squ_test_token_for_stratum";
const errors: string[] = [];
let cluster = false;
let sonar: Server;
let sonarUrl = "";
const sonarHeads: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
const kubectl = (...args: string[]) => execFileSync("kubectl", ["--kubeconfig", kubeconfig, "--context", "kind-stratum-lab", ...args], { encoding: "utf8", input: "" });
const apply = (yaml: string) => execFileSync("kubectl", ["--kubeconfig", kubeconfig, "--context", "kind-stratum-lab", "-n", NS, "apply", "-f", "-"], { encoding: "utf8", input: yaml });

const FIXTURE = `
apiVersion: v1
kind: Secret
metadata: { name: db }
stringData: { password: ${SECRET} }
---
apiVersion: v1
kind: ConfigMap
metadata: { name: settings }
data: { api_key: ${SECRET} }
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
  annotations: { note: "${SECRET}" }
spec:
  replicas: 0
  selector: { matchLabels: { app: orders } }
  template:
    metadata: { labels: { app: orders } }
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/orders:2.3.1
          env: [{ name: DB_PASSWORD, value: ${SECRET} }]
          args: ["--token=${SECRET}"]
---
apiVersion: v1
kind: Service
metadata: { name: orders }
spec: { selector: { app: orders }, ports: [{ port: 80, targetPort: 8080 }] }
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: shop }
spec:
  rules:
    - host: shop.lab.test
      http: { paths: [{ path: /, pathType: Prefix, backend: { service: { name: orders, port: { number: 80 } } } }] }
---
apiVersion: apps/v1
kind: StatefulSet
metadata: { name: db }
spec:
  replicas: 0
  serviceName: db
  selector: { matchLabels: { app: db } }
  template:
    metadata: { labels: { app: db } }
    spec:
      containers:
        - name: postgres
          image: postgres:17-alpine
          resources: { requests: { cpu: 100m, memory: 256Mi }, limits: { memory: 512Mi } }
`;

test.beforeAll(async () => {
  await expect.poll(async () => {
    try { return (await fetch("http://127.0.0.1:9228/json/version")).ok; } catch { return false; }
  }, { timeout: 30_000 }).toBe(true);
  browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
  await expect.poll(() => browser.contexts()[0]?.pages().length ?? 0).toBeGreaterThan(0);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForLoadState("domcontentloaded");
  await mkdir(root, { recursive: true });
  await invoke("workspace_create", { path: root, name: "Discovery v0.8 smoke", kind: "company", starter: false });
  await page.reload();

  if (existsSync(kubeconfig)) {
    try {
      kubectl("delete", "namespace", NS, "--ignore-not-found", "--wait=true", "--timeout=120s");
      kubectl("create", "namespace", NS);
      apply(FIXTURE);
      cluster = true;
    } catch (e) {
      console.warn(`cluster kind non utilizzabile: ${e}`);
    }
  }

  sonar = createServer((req, res) => {
    sonarHeads.push(`${req.method} ${req.url} ${req.headers.authorization ?? ""}`);
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end();
    const url = req.url ?? "";
    const json = (v: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v));
    if (url === "/api/server/version") return res.writeHead(200).end("10.8.1");
    if (url.startsWith("/api/qualitygates/project_status?projectKey=shop%3Aorders")) return json({ projectStatus: { status: "ERROR" } });
    if (url.startsWith("/api/measures/component?component=shop%3Aorders")) {
      return json({ component: { name: "Orders API", measures: [{ metric: "coverage", value: "52.5" }, { metric: "vulnerabilities", value: "2" }, { metric: "bugs", value: "4" }, { metric: "sqale_index", value: "2400" }] } });
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => sonar.listen(0, "127.0.0.1", resolve));
  const address = sonar.address();
  sonarUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

  // An asset written by hand: the import must keep its owner and criticality.
  await invoke("doc_save", { request: { original_id: null, base_revision: null, today: "2026-12-14", bump: null, note: null, body: "Servizio ordini.",
    meta: { id: "asset-orders", kind: "asset", title: "Orders", asset_type: "service", criticality: "critical", evidence: "declared", owner_team: "Payments", environments: ["prod"] } } });
  await page.getByRole("button", { name: "Live Discovery", exact: true }).click();
});
test.afterAll(async () => {
  if (cluster) {
    try { kubectl("delete", "namespace", NS, "--ignore-not-found", "--wait=false"); } catch { /* best effort */ }
  }
  sonar?.close();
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

test("refuses a SonarQube URL that would send the token in clear, and unknown connections", async () => {
  await page.getByRole("button", { name: "+ SonarQube" }).click();
  await form().getByLabel("Id").fill("sonar");
  await form().getByLabel("URL del server").fill("http://sonar.example.com");
  await form().getByRole("button", { name: "Salva connessione" }).click();
  await expect(form().getByRole("alert")).toContainText("HTTPS");
  await form().getByRole("button", { name: "Annulla" }).click();
  // Only get/version on allowed types reach kubectl: anything else is refused before running.
  await expect(invoke("discovery_run", { id: "nope" })).rejects.toThrow(/sconosciuta/);
  expect(existsSync(path.join(root, "discovery", "connections.yaml"))).toBe(false);
});

test("reads a kind cluster read-only, sanitises and imports into the inventory", async () => {
  test.skip(!cluster, "cluster kind stratum-lab non disponibile: eseguire prima i test Engineering Lab");
  test.setTimeout(5 * 60_000);
  await page.getByRole("button", { name: "+ Kubernetes" }).click();
  await form().getByLabel("Id").fill("kind-lab");
  await form().getByLabel("Descrizione").fill("Cluster di laboratorio");
  await expect(form().getByLabel("Contesto kubectl")).toHaveJSProperty("tagName", "SELECT", { timeout: 30_000 });
  await form().getByLabel("Contesto kubectl").selectOption("kind-stratum-lab");
  await form().getByLabel("Nome del cluster nell'inventario").fill("lab");
  await form().getByLabel("Ambiente").selectOption("lab");
  await form().getByLabel("Namespace").fill(NS);
  await form().getByRole("button", { name: "Salva connessione" }).click();

  await page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
  const importer = page.getByRole("region", { name: "Import nell'inventario" });
  await expect(importer).toContainText("ghcr.io/acme/orders:2.3.1", { timeout: 90_000 });
  await expect(importer).toContainText("postgres:17-alpine");
  await expect(page.getByRole("region", { name: "Rilievi di configurazione" })).toContainText("container api senza limite di memoria");

  await importer.getByLabel("Asset per orders").selectOption("asset-orders");
  await importer.getByRole("combobox").first().selectOption("high");
  await importer.getByRole("button", { name: "Importa selezionati (2)" }).click();
  await expect(importer.getByRole("status")).toContainText("2 asset salvati.");
  await page.screenshot({ path: ".test-artifacts/discovery-k8s.png" });

  const orders = await readFile(path.join(root, "inventory", "asset-orders.md"), "utf8");
  expect(orders).toContain("owner_team: Payments");
  expect(orders).toContain("criticality: critical");
  expect(orders).toContain("evidence: detected");
  expect(orders).toContain("source_ref: k8s:lab/discovery-demo/Deployment/orders");
  expect(orders).toContain("version: 2.3.1");
  expect(orders).toMatch(/environments:\s*\n\s*- prod\s*\n\s*- lab/);
  const db = await readFile(path.join(root, "inventory", "k8s-lab-discovery-demo-db.md"), "utf8");
  expect(db).toContain("asset_type: database");
  expect(db).toContain("criticality: high");
  expect(db).toContain("exposure: internal");

  // Nothing sensitive is stored or audited; only read-only commands ran.
  const snapshot = await readFile(path.join(root, "discovery", "kind-lab.json"), "utf8");
  const auditFiles = await readdir(path.join(root, "audit"));
  const audit = (await Promise.all(auditFiles.map((f) => readFile(path.join(root, "audit", f), "utf8")))).join("");
  const inventory = orders + db;
  for (const text of [snapshot, audit, inventory]) {
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain("DB_PASSWORD");
  }
  const commands = audit.trim().split("\n").map((l) => JSON.parse(l).command as string | undefined).filter(Boolean) as string[];
  expect(commands.length).toBeGreaterThan(1);
  for (const c of commands) expect(c).toMatch(/^kubectl (config get-contexts|version|get) /);
  expect(audit).not.toMatch(/secrets|configmaps/);

  // Second run: unchanged. Remove the database: reported as no longer detected, not deleted.
  apply(FIXTURE.split("---").filter((d) => !d.includes("kind: StatefulSet")).join("---"));
  kubectl("-n", NS, "delete", "statefulset", "db", "--wait=true");
  await page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
  await expect(page.getByLabel("Non più rilevati")).toContainText("db", { timeout: 90_000 });
  await expect(importer.locator("tr", { hasText: "orders" })).toContainText("Invariato");
  expect(existsSync(path.join(root, "inventory", "k8s-lab-discovery-demo-db.md"))).toBe(true);
});

test("reads SonarQube with a keychain token and links projects to assets", async () => {
  await page.getByRole("button", { name: "+ SonarQube" }).click();
  await form().getByLabel("Id").fill("sonar");
  await form().getByLabel("URL del server").fill(sonarUrl);
  await form().getByLabel("Progetti").fill("shop:orders");
  await form().getByLabel("Token").fill(TOKEN);
  await form().getByRole("button", { name: "Salva connessione" }).click();
  await expect(page.getByText("token nel portachiavi")).toBeVisible();
  const yaml = await readFile(path.join(root, "discovery", "connections.yaml"), "utf8");
  expect(yaml).toContain("type: sonarqube");
  expect(yaml).not.toContain(TOKEN);

  await page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
  const projects = page.getByRole("region", { name: "Progetti SonarQube" });
  await expect(projects).toContainText("Orders API", { timeout: 30_000 });
  await expect(projects).toContainText("Non superato");
  await expect(projects).toContainText("52.5%");
  await expect(projects).toContainText("5 g");
  await projects.getByLabel("Asset per shop:orders").selectOption("asset-orders");
  await projects.getByRole("button", { name: "Aggiorna asset collegati" }).click();
  await expect(projects.getByRole("status")).toContainText("1 asset aggiornati.");
  const orders = await readFile(path.join(root, "inventory", "asset-orders.md"), "utf8");
  expect(orders).toContain("sonar_project: shop:orders");
  expect(orders).toContain("quality_gate: Non superato");
  expect(orders).toContain("coverage: 52.5%");
  expect(sonarHeads.length).toBe(3);
  expect(sonarHeads.every((h) => h.startsWith("GET ") && h.endsWith(`Bearer ${TOKEN}`))).toBe(true);
  const auditFiles = await readdir(path.join(root, "audit"));
  for (const f of auditFiles) expect(await readFile(path.join(root, "audit", f), "utf8")).not.toContain(TOKEN);
});

test("puts quality, live configuration and risk side by side", async () => {
  await page.getByRole("button", { name: "Quality & Reliability", exact: true }).click();
  const row = page.getByRole("table", { name: "Qualità per asset" }).locator("tr", { hasText: "Orders" });
  await expect(row).toContainText("Critica");
  await expect(row).toContainText("Quality Gate non superato");
  await expect(row).toContainText("2 vulnerabilità");
  if (cluster) await expect(row).toContainText("avvisi live");
  await page.screenshot({ path: ".test-artifacts/quality.png" });
  await row.getByRole("button", { name: "Orders" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
});

test("deleting a connection removes its token from the keychain", async () => {
  await page.getByRole("button", { name: "Live Discovery", exact: true }).click();
  await page.getByRole("complementary", { name: "Connessioni" }).getByRole("button", { name: /^sonar/ }).click();
  await page.getByRole("button", { name: "Elimina" }).click();
  await page.getByRole("button", { name: "Conferma eliminazione" }).click();
  await expect(page.getByRole("complementary", { name: "Connessioni" })).not.toContainText(sonarUrl);
  // Same id again, no token: the keychain entry is gone.
  await invoke("discovery_connection_save", { connection: { id: "sonar", type: "sonarqube", url: sonarUrl }, token: null });
  const list = await invoke<{ id: string; token: boolean }[]>("discovery_connections");
  expect(list.find((c) => c.id === "sonar")?.token).toBe(false);
  await invoke("discovery_connection_delete", { id: "sonar" });
  expect(errors).toEqual([]);
});

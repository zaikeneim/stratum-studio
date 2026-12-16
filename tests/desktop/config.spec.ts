import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Configuration Studio and model import v1.5 on the real app: generation from a saved view,
// static validation, docker compose config, conflicts with manual edits, imports from
// Compose, Kubernetes YAML, Helm chart and Terraform plan JSON.
let browser: Browser;
let page: Page;
const stamp = Date.now();
const root = path.resolve(".test-artifacts", `config-${stamp}`);
const sources = path.resolve(".test-artifacts", `config-sources-${stamp}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
const studio = () => page.getByRole("dialog", { name: "Configuration Studio" });
const files = () => studio().getByRole("list", { name: "File generati" });

const view = {
  id: "arch-1", kind: "architecture", title: "Ordini", scenario: "as-is", level: "container", environment: "staging", criticality: "high",
  nodes: [
    { id: "api", name: "Orders API", element_type: "container", component: "nodejs-api", technology: "Node.js", properties: { port: 8080, health_endpoint: "/healthz" }, facts: { replicas: 3, exposure: "public" }, position: { x: 0, y: 0 } },
    { id: "worker", name: "Worker", element_type: "container", component: "nodejs-worker", technology: "Node.js", position: { x: 300, y: 0 } },
    { id: "db", name: "Orders DB", element_type: "container", component: "postgresql", technology: "PostgreSQL", properties: { version: "17" }, position: { x: 0, y: 200 } },
    { id: "cache", name: "Cache", element_type: "container", component: "redis", technology: "Redis", position: { x: 300, y: 200 } },
  ],
  relationships: [
    { id: "r1", source: "api", target: "db", label: "SQL", kind: "database" },
    { id: "r2", source: "worker", target: "db", label: "SQL", kind: "database" },
    { id: "r3", source: "api", target: "cache", label: "sessioni", kind: "tcp" },
  ],
};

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
  await mkdir(path.join(sources, "shop", "templates"), { recursive: true });
  await invoke("workspace_create", { path: root, name: "Config v1.5", kind: "company", starter: false });
  await invoke("doc_save", { request: { original_id: null, base_revision: null, meta: view, body: "## Contesto\n", bump: null, note: null, today } });
  await page.reload();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("generates Kubernetes manifests from the view, with unknowns and static validation", async () => {
  await page.getByRole("button", { name: "Genera configurazioni" }).click();
  await expect(files()).toContainText("00-namespace.yaml");
  await expect(files()).toContainText("api.yaml");
  await expect(files()).toContainText("README.md");
  await expect(files().getByText("Nuovo")).toHaveCount(4);
  await files().getByRole("button", { name: /^api\.yaml/ }).click();
  const content = studio().getByLabel("Contenuto generato");
  await expect(content).toContainText("kind: Deployment");
  await expect(content).toContainText("replicas: 3");
  await expect(content).toContainText("name: db-credentials");
  await expect(content).toContainText("CACHE_PASSWORD");
  const summary = studio().getByRole("region", { name: "Riepilogo della generazione" });
  await expect(summary).toContainText("Orders DB: database non generato su Kubernetes");
  await expect(summary).toContainText("Secret db-credentials");
  await expect(studio()).toContainText("Critico 0");
  await studio().getByLabel("Tag delle immagini").fill("latest");
  await expect(studio().getByRole("alert")).toContainText("tag");
  await studio().getByLabel("Tag delle immagini").fill("1.5.0");
  await studio().getByRole("button", { name: "Scrivi 4 file nel workspace" }).click();
  await expect(studio().getByRole("status").first()).toContainText("4 file scritti");
  await expect(files().getByText("Invariato")).toHaveCount(4);
  const api = await readFile(path.join(root, "infrastructure/generated/arch-1/kubernetes/api.yaml"), "utf8");
  expect(api).toContain("image: registry.example.invalid/api:1.5.0");
  expect(api).toMatch(/^# Generato da Stratum/);
  expect(api).not.toMatch(/password: [^\n]*[A-Za-z0-9]{6}/i);
});

test("renders the Helm chart in process and writes it", async () => {
  await studio().getByRole("tab", { name: "Helm chart" }).click();
  await expect(files()).toContainText("arch-1/Chart.yaml");
  await expect(files()).toContainText("arch-1/templates/api.yaml");
  await files().getByRole("button", { name: /templates\/api\.yaml/ }).click();
  await expect(studio().getByLabel("Contenuto generato")).toContainText("{{ .Values.workloads.api.replicas }}");
  await expect(studio()).toContainText("Errore 0");
  await studio().getByRole("button", { name: /^Scrivi \d+ file nel workspace$/ }).click();
  await expect(studio().getByRole("status").first()).toContainText("file scritti");
});

test("compose: docker compose config passes, a manual edit is a conflict, the file opens in Infrastructure Studio", async () => {
  test.setTimeout(120_000);
  await studio().getByRole("tab", { name: "Docker Compose" }).click();
  await files().getByRole("button", { name: /^compose\.yaml/ }).click();
  await expect(studio().getByLabel("Contenuto generato")).toContainText("POSTGRES_PASSWORD: ${DB_PASSWORD:?");
  await studio().getByRole("button", { name: "Scrivi 2 file nel workspace" }).click();
  await expect(studio().getByRole("status").first()).toContainText("2 file scritti");
  await studio().getByRole("button", { name: "Valida con docker compose config" }).click();
  await expect(studio().getByRole("status", { name: "Esito docker compose config" })).toContainText("nessun errore", { timeout: 60_000 });

  const rel = "infrastructure/generated/arch-1/compose/compose.yaml";
  const current = await invoke<{ text: string; revision: string }>("infra_read", { path: rel });
  await invoke("infra_save", { request: { path: rel, text: current.text.replace("restart: unless-stopped", "restart: always"), base_revision: current.revision } });
  const doc = await invoke<{ meta: typeof view; revision: string; body: string }>("doc_get", { id: "arch-1" });
  await invoke("doc_save", { request: { original_id: "arch-1", base_revision: doc.revision, meta: { ...doc.meta, nodes: doc.meta.nodes.map((n) => (n.id === "api" ? { ...n, properties: { ...n.properties, port: 9090 } } : n)) }, body: doc.body, bump: null, note: null, today } });
  await studio().getByRole("button", { name: "Chiudi" }).click();
  await page.getByRole("button", { name: "Genera configurazioni" }).click();
  await studio().getByRole("tab", { name: "Docker Compose" }).click();
  await expect(files().getByText("Modificato a mano")).toHaveCount(1);
  await files().getByRole("button", { name: /^compose\.yaml/ }).click();
  await expect(studio().getByLabel("Righe solo nel file attuale")).toContainText("restart: always");
  await expect(studio().getByLabel("Righe solo nella generazione")).toContainText("9090");
  await studio().getByRole("button", { name: "Scrivi 1 file nel workspace" }).click();
  await expect(studio().getByRole("status").first()).toContainText("1 file scritti");
  await expect(files().getByText("Da aggiornare")).toHaveCount(0);
  expect(await readFile(path.join(root, rel), "utf8")).toContain("restart: always");
  await files().getByRole("button", { name: /^compose\.yaml/ }).click();
  await studio().getByLabel(/Sovrascrivi con la nuova generazione/).check();
  await studio().getByRole("button", { name: "Scrivi 1 file nel workspace" }).click();
  await expect(files().getByText("Modificato a mano")).toHaveCount(0);
  await expect(files().getByText("Invariato")).toHaveCount(2);
  const after = await readFile(path.join(root, rel), "utf8");
  expect(after).toContain("9090");
  expect(after).not.toContain("restart: always");
  await page.screenshot({ path: path.resolve(".test-artifacts", "config-v1.5-studio.png") });
  await studio().getByRole("button", { name: "Apri in Infrastructure Studio" }).click();
  await expect(page.getByRole("heading", { name: "Infrastructure Studio" })).toBeVisible();
  await expect(page.getByText(rel, { exact: true })).toBeVisible();
  await expect(page.getByText(/Docker Compose · unità/)).toBeVisible();
});

test("imports Compose, Kubernetes YAML, a Helm chart and a Terraform plan into draft AS-IS views", async () => {
  await writeFile(path.join(sources, "compose.yaml"), "services:\n  web:\n    image: ghcr.io/acme/web:2.0.0\n    ports: [\"8080:80\"]\n    environment: {API_TOKEN: abcdef123456}\n    depends_on: [db]\n  db:\n    image: postgres:16\n");
  await writeFile(path.join(sources, "app.yaml"), "apiVersion: apps/v1\nkind: Deployment\nmetadata: {name: api}\nspec:\n  replicas: 2\n  template:\n    metadata: {labels: {app: api}}\n    spec: {containers: [{name: api, image: \"ghcr.io/acme/api:1.0.0\"}]}\n---\napiVersion: v1\nkind: Service\nmetadata: {name: api}\nspec: {selector: {app: api}, ports: [{port: 80}]}\n---\napiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata: {name: web}\nspec: {rules: [{host: shop.example.com, http: {paths: [{path: /, pathType: Prefix, backend: {service: {name: api, port: {number: 80}}}}]}}]}\n");
  await writeFile(path.join(sources, "shop", "Chart.yaml"), "apiVersion: v2\nname: shop\nversion: 0.1.0\n");
  await writeFile(path.join(sources, "shop", "values.yaml"), "image: ghcr.io/acme/shop:1.0.0\n");
  await writeFile(path.join(sources, "shop", "templates", "deploy.yaml"), "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: shop\nspec:\n  template:\n    metadata:\n      labels: {app: shop}\n    spec:\n      containers:\n        - name: shop\n          image: {{ .Values.image }}\n");
  await writeFile(path.join(sources, "plan.json"), JSON.stringify({
    format_version: "1.2", terraform_version: "1.9.5",
    planned_values: { root_module: { resources: [
      { address: "aws_vpc.main", mode: "managed", type: "aws_vpc", name: "main", values: { cidr_block: "10.0.0.0/16" }, sensitive_values: {} },
      { address: "aws_db_instance.orders", mode: "managed", type: "aws_db_instance", name: "orders", values: { identifier: "orders", engine: "postgres", password: "Sup3rSecret!" }, sensitive_values: { password: true } },
    ] } },
    configuration: { root_module: { resources: [{ address: "aws_db_instance.orders", expressions: { vpc_security_group_ids: { references: ["aws_vpc.main.id", "aws_vpc.main"] } } }] } },
  }));
  const dialog = () => page.getByRole("dialog", { name: "Importa nel modello" });
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  for (const [kind, file, elements, rels] of [["compose", "compose.yaml", 2, 1], ["kubernetes", "app.yaml", 2, 1], ["helm", "shop", 1, 0], ["terraform-plan", "plan.json", 2, 1]] as const) {
    await page.getByRole("button", { name: "Importa…" }).click();
    await dialog().getByLabel("Fonte").selectOption(kind);
    await dialog().getByLabel("Percorso").fill(path.join(sources, file));
    await dialog().getByRole("button", { name: "Leggi" }).click();
    await expect(dialog().getByRole("region", { name: "Anteprima dell'import" })).toContainText(`${elements} elementi, ${rels} relazioni`);
    await dialog().getByRole("button", { name: "Apri nell'editor" }).click();
    await expect(page.getByRole("dialog", { name: "Editor architettura" })).toBeVisible();
    await page.getByRole("button", { name: "Salva architettura", exact: true }).click();
    await expect(page.getByRole("heading", { name: `${file} (importato)` })).toBeVisible();
  }
  const imported = await Promise.all(["arch-2", "arch-3", "arch-4", "arch-5"].map((id) => readFile(path.join(root, "architecture", `${id}.md`), "utf8")));
  for (const text of imported) {
    expect(text).toContain("## Provenienza");
    expect(text).toContain("scenario: as-is");
    expect(text).not.toContain("abcdef123456");
    expect(text).not.toContain("Sup3rSecret");
  }
  expect(imported[3]).toContain("component: aws-rds");
  const { readdir } = await import("node:fs/promises");
  expect((await readdir(root, { recursive: true })).some((f) => String(f).endsWith("plan.json"))).toBe(false);
  expect(errors).toEqual([]);
});

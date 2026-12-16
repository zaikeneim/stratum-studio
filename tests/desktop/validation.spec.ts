import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

// Architecture Validation Lab v1.6 on the real app with real containers: fault injection on a saved
// view, AS-IS/TO-BE comparison with measured metrics, generated reports, obsolescence.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `validation-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
async function failure(command: string, args: Record<string, unknown>): Promise<string> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__
    .invoke(command, args).then(() => "nessun errore", (e) => JSON.stringify(e)), { command, args });
}
type Doc = { id: string; revision: string; body: string; meta: Record<string, unknown> };
const save = (meta: Record<string, unknown>) => invoke("doc_save", { request: { original_id: null, base_revision: null, meta, body: "## Contesto\n", bump: null, note: null, today } });
const leftovers = () => execFileSync("docker", ["ps", "-aq", "--filter", "label=stratum.vlab"]).toString().trim();
const networks = () => execFileSync("docker", ["network", "ls", "-q", "--filter", "name=stratum-vlab-"]).toString().trim();

const view = (id: string, replicas: number, extra: Record<string, unknown> = {}) => ({
  id, kind: "architecture", title: replicas > 1 ? "Ordini HA" : "Ordini", scenario: "as-is", level: "container", environment: "staging", criticality: "high",
  nodes: [
    { id: "api", name: "Orders API", element_type: "container", component: "nodejs-api", technology: "Node.js", properties: { port: 8080 }, facts: { replicas }, position: { x: 0, y: 0 } },
    { id: "db", name: "Orders DB", element_type: "container", component: "postgresql", technology: "PostgreSQL", properties: { version: "17" }, position: { x: 0, y: 200 } },
    { id: "grafana", name: "Grafana", element_type: "container", component: "grafana", technology: "Grafana", position: { x: 300, y: 0 } },
  ],
  relationships: [
    { id: "r1", source: "api", target: "db", label: "SQL", kind: "database" },
    { id: "r2", source: "grafana", target: "api", label: "metriche", kind: "monitoring" },
  ],
  ...extra,
});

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
  await invoke("workspace_create", { path: root, name: "Validation v1.6", kind: "company", starter: false });
  await save(view("arch-1", 1));
  await save(view("arch-2", 2, { scenario: "to-be", baseline: "arch-1", branch_status: "active" }));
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

const lab = () => page.getByRole("region", { name: "Architecture Validation Lab" });

test("offers the scenario catalogue and only the elements the lab can start", async () => {
  await page.getByRole("complementary", { name: "Architetture" }).getByRole("button", { name: /Ordini HA/ }).click();
  await page.getByRole("tab", { name: "Validation Lab" }).click();
  await expect(lab().getByLabel("Scenario di guasto").locator("option")).toHaveCount(5);
  await lab().getByLabel("Scenario di guasto").selectOption("dependency-down");
  const targets = lab().getByLabel("Elemento del guasto").locator("option");
  await expect(targets).toHaveText([/Orders API · applicazione · 2 istanze · ingresso/, /Orders DB · dati · 1 istanza/]);
  await expect(lab()).toContainText("Non avviati nel laboratorio: Grafana");
  await lab().getByLabel("Scenario di guasto").selectOption("latency");
  await expect(targets).toHaveCount(1);
  await expect(lab().getByRole("definition").first()).toContainText("400 ms");
  await expect(lab().getByText("simulato", { exact: true })).toBeVisible();
  await lab().getByLabel("Durata del guasto (s)").fill("2");
  await expect(lab().getByText("Durata del guasto (s): fra 5 e 120.")).toBeVisible();
  await expect(lab().getByRole("button", { name: "Esegui validazione" })).toBeDisabled();
  // The backend refuses what the form refuses, and free-form scenarios.
  const base = { architecture: "arch-2", compare: false, scenario: "instance-loss", target: "api", fault_seconds: 10, availability_min_pct: 99, recovery_max_s: 30, p95_max_ms: 1000 };
  expect(await failure("vlab_run", { request: { ...base, fault_seconds: 2 }, today })).toContain("fra 5 e 120");
  expect(await failure("vlab_run", { request: { ...base, scenario: "rm -rf" }, today })).toContain("scenario sconosciuto");
  expect(await failure("vlab_run", { request: { ...base, architecture: "arch-1", compare: true }, today })).toContain("TO-BE con baseline");
});

test("loses an instance on AS-IS and TO-BE: redundancy shows in the measured comparison", async () => {
  test.setTimeout(420_000);
  await lab().getByLabel("Scenario di guasto").selectOption("instance-loss");
  await lab().getByLabel("Elemento del guasto").selectOption("api");
  await lab().getByLabel("Durata del guasto (s)").fill("10");
  await lab().getByRole("checkbox").check();
  await lab().getByRole("button", { name: "Esegui validazione" }).click();
  await expect(lab().getByRole("status")).toContainText("VLR-001:", { timeout: 400_000 });
  await expect(lab().getByLabel("Log del laboratorio")).toContainText("docker stop");
  await page.screenshot({ path: path.resolve(".test-artifacts", "validation-v1.6-lab.png") });

  const r = await invoke<Doc>("doc_get", { id: "VLR-001" });
  expect(r.meta).toMatchObject({ kind: "validation_report", architecture: "arch-2", baseline: "arch-1", scenario: "instance-loss", target: "api", level: "4-local-integration", simulated: false });
  type Run = { architecture: string; outcome: string; target_replicas: number; metrics: { fault_availability_pct: number; recovery_s: number | null } };
  const [asis, tobe] = r.meta.runs as Run[];
  expect([asis.architecture, asis.target_replicas, tobe.architecture, tobe.target_replicas]).toEqual(["arch-1", 1, "arch-2", 2]);
  expect(asis.metrics.fault_availability_pct).toBeLessThan(50);
  expect(asis.outcome).not.toBe("passed");
  expect(tobe.metrics.fault_availability_pct).toBeGreaterThan(90);
  expect(tobe.metrics.recovery_s).not.toBeNull();
  expect(r.body).toContain("## Confronto");
  expect(r.body).toContain("## Limiti del test");
  expect(r.body).toMatch(/docker stop -t 2 [0-9a-f]{12}/);
  expect(r.body).not.toMatch(/POSTGRES_PASSWORD[=:]\s*\w/);
  const file = await readFile(path.join(root, "validation-reports", "VLR-001.md"), "utf8");
  expect(file).toContain("kind: validation_report");
  expect(leftovers()).toBe("");
  expect(networks()).toBe("");

  const reports = lab().getByRole("region", { name: "Report di validazione dell'architettura" });
  await expect(reports.getByRole("row")).toHaveCount(2);
  await expect(reports).toContainText("attuale");
  await lab().getByRole("button", { name: "Apri il report →" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Perdita di un'istanza/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica", exact: true })).toHaveCount(0);
  expect(await failure("doc_save", { request: { original_id: "VLR-001", base_revision: r.revision, meta: { ...r.meta, outcome: "passed" }, body: r.body, bump: null, note: null, today } })).toContain("non si modificano");
  await page.getByRole("button", { name: "← Ordini HA" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Ordini HA" })).toBeVisible();
});

test("a dependency outage propagates; a later change to the view makes reports obsolete", async () => {
  test.setTimeout(300_000);
  const [id] = await invoke<[string]>("vlab_run", { request: { architecture: "arch-1", compare: false, scenario: "dependency-down", target: "db", fault_seconds: 8, availability_min_pct: 99, recovery_max_s: 30, p95_max_ms: 1000 }, today });
  const r = await invoke<Doc>("doc_get", { id });
  // Total outage while the database is down: availability and p95 fail, recovery after the restart passes.
  expect(r.meta).toMatchObject({ architecture: "arch-1", outcome: "partial", target_name: "Orders DB" });
  expect(r.meta.baseline).toBeUndefined();
  const [run] = r.meta.runs as { metrics: { fault_availability_pct: number; baseline_availability_pct: number } }[];
  expect(run.metrics.baseline_availability_pct).toBe(100);
  expect(run.metrics.fault_availability_pct).toBe(0);
  expect(leftovers()).toBe("");

  const v = await invoke<Doc>("doc_get", { id: "arch-1" });
  await invoke("doc_save", { request: { original_id: "arch-1", base_revision: v.revision, meta: { ...v.meta, title: "Ordini (rivista)" }, body: v.body, bump: null, note: null, today } });
  const list = await invoke<{ id: string; stale: boolean }[]>("vlab_reports", { architecture: "arch-1" });
  expect(list.map((x) => [x.id, x.stale])).toEqual(expect.arrayContaining([["VLR-001", true], [id, true]]));
  expect((await invoke<{ id: string; stale: boolean }[]>("vlab_reports", { architecture: "arch-2" })).find((x) => x.id === id)).toBeUndefined();

  const audit = await readdir(path.join(root, "audit"));
  const lines = (await readFile(path.join(root, "audit", audit.find((f) => f.startsWith("vlab-"))!), "utf8")).trim().split("\n");
  expect(lines.length).toBeGreaterThan(10);
  expect(lines.every((l) => JSON.parse(l).mode === "vlab")).toBe(true);
  expect(errors).toEqual([]);
});

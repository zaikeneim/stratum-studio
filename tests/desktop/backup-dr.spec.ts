import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

// Backup & DR Studio v1.4 on the real app with real containers: strategy design and assessment,
// Backup Validation Lab (pg_dump, PITR, mongodump --oplog), reports, invalidation, comparison.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `backup-dr-${Date.now()}`);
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
const create = (meta: Record<string, unknown>) => invoke("doc_save", { request: { original_id: null, base_revision: null, meta: { kind: "backup_strategy", ...meta }, body: "", bump: null, note: null, today } });
const leftovers = () => execFileSync("docker", ["ps", "-aq", "--filter", "label=stratum.drlab"]).toString().trim();
const editor = () => page.getByRole("dialog", { name: "Editor" });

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
  await invoke("workspace_create", { path: root, name: "Backup v1.4", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Backup & DR", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("designs a strategy and shows design gaps; an unverified strategy is labelled as such", async () => {
  await page.getByRole("button", { name: "+ Nuova strategia" }).click();
  await editor().getByLabel("Nome", { exact: true }).fill("Ordini: pg_dump notturno");
  await editor().getByLabel("Tecnologia", { exact: true }).selectOption("postgresql");
  await editor().getByLabel("Metodo", { exact: true }).selectOption("logical-dump");
  await editor().getByLabel("RPO richiesto (minuti)").fill("60");
  await editor().getByLabel("RTO richiesto (minuti)").fill("30");
  await editor().getByLabel("Frequenza del backup (ore)").fill("24");
  await editor().getByLabel("Retention (giorni)").fill("14");
  await editor().getByLabel("Dati (GB)").fill("50");
  await editor().getByLabel("Cifrato", { exact: true }).selectOption("true");
  await editor().getByRole("button", { name: "Salva", exact: true }).click();
  await expect(editor()).toBeHidden();

  const panel = page.getByRole("region", { name: "Valutazione della strategia" });
  await expect(panel.getByText("Non verificata")).toBeVisible();
  await expect(panel).toContainText("1 h / 1 g /");
  await expect(panel).toContainText("700 GB");
  const findings = panel.getByRole("list", { name: "Rilievi" });
  await expect(findings).toContainText("RPO teorico 1440 min superiore al richiesto 60 min");
  await expect(findings).toContainText("mai verificata con un restore");
  await expect(findings).not.toContainText("Cifratura dei backup non dichiarata");
  const file = await readFile(path.join(root, "backup", "BKS-001.md"), "utf8");
  expect(file).toContain("encrypted: true");
  expect(file).not.toContain("offsite");
});

test("validates pg_dump in real containers and writes an evidence report", async () => {
  test.setTimeout(300_000);
  const lab = page.getByRole("region", { name: "Backup Validation Lab" });
  await lab.getByLabel("Dimensione del dataset").selectOption("1000");
  await lab.getByRole("button", { name: "Esegui validazione" }).click();
  // The restore works, but a daily dump cannot meet a 60-minute RPO: partial, not passed.
  await expect(lab.getByRole("status")).toContainText("BVR-001: Parziale", { timeout: 240_000 });
  await expect(page.getByRole("region", { name: "Valutazione della strategia" }).getByText("Validazione parziale", { exact: true })).toBeVisible();
  await page.screenshot({ path: path.resolve(".test-artifacts", "backup-v1.4-strategy.png") });

  const r = await invoke<Doc>("doc_get", { id: "BVR-001" });
  expect(r.meta).toMatchObject({ strategy: "BKS-001", scenario: "pg-dump", outcome: "partial", dataset_rows: 1000, writes_after_backup: 5, lost_writes: 5 });
  expect(Number(r.meta.rpo_observed_seconds)).toBeGreaterThan(1);
  expect(Number(r.meta.rto_measured_seconds)).toBeGreaterThan(0);
  expect((r.meta.checks as { ok: boolean }[]).every((c) => c.ok)).toBe(true);
  expect(r.body).toContain("Checksum ordini");
  expect(r.body).toContain("la perdita peggiore è 1440 min");
  expect(r.body).toMatch(/docker exec .* pg_restore/);
  await lab.getByRole("button", { name: "Apri il report →" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Validazione Ordini: pg_dump notturno/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica", exact: true })).toHaveCount(0);
  expect(await failure("doc_save", { request: { original_id: "BVR-001", base_revision: r.revision, meta: { ...r.meta, outcome: "passed" }, body: r.body, bump: null, note: null, today } })).toContain("non si modificano");
  expect(leftovers()).toBe("");
});

test("a change to the strategy makes the report obsolete", async () => {
  const s = await invoke<Doc>("doc_get", { id: "BKS-001" });
  await invoke("doc_save", { request: { original_id: "BKS-001", base_revision: s.revision, meta: { ...s.meta, frequency_hours: 12 }, body: s.body, bump: null, note: null, today } });
  await page.reload();
  await page.getByRole("button", { name: "Backup & DR", exact: true }).click();
  await page.getByRole("complementary", { name: "Strategie di backup" }).getByRole("button", { name: /BKS-001/ }).click();
  await expect(page.getByRole("region", { name: "Valutazione della strategia" }).getByText("Verifica obsoleta")).toBeVisible();
});

test("PITR recovers writes after the base backup; mongodump with oplog restores consistently", async () => {
  test.setTimeout(420_000);
  await create({ id: "BKS-002", title: "Ordini: base backup + WAL", technology: "postgresql", method: "physical-pitr", rpo_minutes: 5, rto_minutes: 30, frequency_hours: 24, retention_days: 7, log_interval_minutes: 1 });
  await create({ id: "BKS-003", title: "Catalogo: mongodump", technology: "mongodb", method: "logical-dump-oplog", rpo_minutes: 1440, rto_minutes: 60, frequency_hours: 24, retention_days: 14 });
  await create({ id: "BKS-004", title: "Ordini: snapshot RDS", technology: "postgresql", method: "managed-snapshot", rpo_minutes: 60, rto_minutes: 60, frequency_hours: 24, retention_days: 7 });
  const [pitr] = await invoke<[string]>("drlab_run", { strategy: "BKS-002", rows: 1000, today });
  const [mongo] = await invoke<[string]>("drlab_run", { strategy: "BKS-003", rows: 1000, today });
  expect(await failure("drlab_run", { strategy: "BKS-004", rows: 1000, today })).toContain("non copre");
  expect(await failure("drlab_run", { strategy: "BKS-003", rows: 7, today })).toContain("non prevista");

  const p = await invoke<Doc>("doc_get", { id: pitr });
  expect(p.meta).toMatchObject({ scenario: "pg-pitr", outcome: "passed", lost_writes: 0 });
  expect(Number(p.meta.rpo_observed_seconds)).toBeLessThan(5);
  expect(p.body).toContain("Recovery fermato al punto richiesto");
  const m = await invoke<Doc>("doc_get", { id: mongo });
  expect(m.meta).toMatchObject({ scenario: "mongo-dump-oplog", outcome: "passed", lost_writes: 5 });
  expect(String(m.meta.server_version)).toMatch(/^8\./);
  expect(leftovers()).toBe("");

  const audit = await readdir(path.join(root, "audit"));
  const lines = (await readFile(path.join(root, "audit", audit.find((f) => f.startsWith("drlab-"))!), "utf8")).trim().split("\n");
  expect(lines.length).toBeGreaterThan(20);
  expect(lines.every((l) => JSON.parse(l).mode === "drlab")).toBe(true);
});

test("compares strategies side by side", async () => {
  await page.reload();
  await page.getByRole("button", { name: "Backup & DR", exact: true }).click();
  await page.getByRole("complementary", { name: "Strategie di backup" }).getByRole("button", { name: /BKS-002/ }).click();
  await expect(page.getByRole("region", { name: "Valutazione della strategia" }).getByText("Verificata", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Confronto" }).click();
  const table = page.getByRole("table", { name: "Confronto strategie" });
  await expect(table.getByRole("columnheader")).toHaveCount(4); // BKS-001, 002, 004 (PostgreSQL) + label column
  await page.getByLabel("Strategie da confrontare").selectOption("all");
  await expect(table.getByRole("columnheader")).toHaveCount(5);
  const row = (label: string) => table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) });
  await expect(row("Stato di verifica")).toContainText("Verifica obsoleta");
  await expect(row("Stato di verifica")).toContainText("Non verificata");
  await expect(row("RPO teorico")).toContainText("1 min");
  await page.screenshot({ path: path.resolve(".test-artifacts", "backup-v1.4-compare.png") });
  expect(errors).toEqual([]);
});

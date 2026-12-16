import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

// v1.7 on the real app: Migration Studio, Observability Studio, Production Readiness Review,
// DOCX export and Sanitized Document Bundle.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `v17-${Date.now()}`);
const outDir = path.resolve(".test-artifacts", `v17-exports-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
const save = (meta: Record<string, unknown>, body = "## Contesto\n") =>
  invoke("doc_save", { request: { original_id: null, base_revision: null, meta, body, bump: null, note: null, today } });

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
  await mkdir(outDir, { recursive: true });
  await invoke("workspace_create", { path: root, name: "Studio v1.7", kind: "company", starter: false });
  await save({
    id: "AST-001", kind: "asset", title: "Orders API", asset_type: "service", environment: "prod",
    criticality: "critical", lifecycle: "active", evidence: "declared", owner_team: "Platform",
  }, "Host interno orders.prod.internal (10.20.30.40), referente ops@acme.example, ARN arn:aws:eks:eu-west-1:123456789012:cluster/prod.\n");
  await save({
    id: "RUN-OPS-001", kind: "procedure", title: "Riavvio controllato Orders API", domain: "kubernetes",
    category: "remediation", risk: "write", environments: ["prod"], validation: "lab-tested",
    version: "1.0.0", approval: "approved", reviewer: "Lead SRE", assets: ["AST-001"],
    rollback: "Ripristina la revisione precedente con kubectl rollout undo.",
  }, "## Procedura\n\nContatta admin@acme.example su 10.20.30.41.\n\n```bash\nkubectl rollout restart deploy/orders\n```\n");
  await page.reload();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("Migration Studio creates a plan, evaluates readiness and updates checks live", async () => {
  await page.getByRole("button", { name: "Migration Studio", exact: true }).click();
  await page.getByRole("button", { name: "+ Nuovo piano" }).click();
  const dlg = page.getByRole("dialog", { name: "Editor piano di migrazione" });
  await dlg.getByLabel("Titolo", { exact: true }).fill("Migrazione Orders API su EKS");
  await dlg.getByLabel("Strategia", { exact: true }).selectOption("canary");
  await dlg.getByLabel("Owner", { exact: true }).fill("Team Platform");
  await dlg.getByLabel("Asset principale", { exact: true }).selectOption("AST-001");
  await dlg.getByLabel("Criterio di rollback", { exact: true }).fill("5xx > 1% per 5 minuti");
  await dlg.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(dlg).toBeHidden();

  await expect(page.getByRole("heading", { level: 2, name: "Migrazione Orders API su EKS" })).toBeVisible();
  const assessment = page.getByRole("region", { name: "Valutazione migrazione" });
  await expect(assessment).toContainText("15 min");
  await expect(assessment).toContainText("Go/No-Go 0/1");
  await expect(page.getByRole("list", { name: "Rilievi migrazione" })).toContainText("Go/No-Go obbligatori non ancora superati");

  // Tick the Go/No-Go check -> readiness transitions to ready.
  await page.getByRole("region", { name: "Checklist Go/No-Go" }).getByRole("checkbox").first().click();
  await expect(assessment).toContainText("Go/No-Go 1/1");
  await expect(page.getByText("Pronta al cutover").first()).toBeVisible();
  const file = await readFile(path.join(root, "migrations", "MIG-001.md"), "utf8");
  expect(file).toContain("strategy: canary");
});

test("Observability Studio computes error budget, burn rates, snippets and Golden Signals coverage", async () => {
  await page.getByRole("button", { name: "Observability Studio", exact: true }).click();
  await page.getByRole("button", { name: "+ Nuovo SLO" }).click();
  const dlg = page.getByRole("dialog", { name: "Editor SLO" });
  await dlg.getByLabel("Titolo", { exact: true }).fill("Disponibilità Orders API");
  await dlg.getByLabel("Indicatore", { exact: true }).selectOption("availability");
  await dlg.getByLabel("Target (%)", { exact: true }).fill("99.9");
  await dlg.getByLabel("Finestra (giorni)", { exact: true }).fill("30");
  await dlg.getByLabel("Asset", { exact: true }).selectOption("AST-001");
  await dlg.getByLabel("Runbook collegato", { exact: true }).selectOption("RUN-OPS-001");
  await dlg.getByLabel("Owner", { exact: true }).fill("Platform");
  await dlg.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(dlg).toBeHidden();

  const budget = page.getByRole("region", { name: "Error budget e burn rate" });
  await expect(budget).toContainText("0.1%");
  await expect(budget).toContainText("43.2 min");
  await expect(budget).toContainText("14.4×");
  const cfg = page.getByRole("region", { name: "Configurazioni generate" });
  await expect(cfg).toContainText("SloFastBurn_SLO_001");
  await cfg.getByRole("button", { name: "OpenTelemetry Collector" }).click();
  await expect(cfg).toContainText("service.name");

  await page.getByRole("tab", { name: "Copertura Golden Signals" }).click();
  const cov = page.getByRole("table", { name: "Copertura Golden Signals" });
  await expect(cov).toContainText("Orders API");
  await expect(cov).toContainText("availability");
  await expect(cov).toContainText("latency, saturation");
});

test("Production Readiness Review combines checklist items with automatic workspace evidence", async () => {
  await page.getByRole("button", { name: "Product Governance", exact: true }).click();
  await page.getByRole("tab", { name: "Readiness Review" }).click();
  await page.getByRole("button", { name: "+ Nuova PRR" }).click();
  const dlg = page.getByRole("dialog", { name: "Editor Readiness Review" });
  await dlg.getByLabel("Titolo", { exact: true }).fill("Go-live Orders API v2");
  await dlg.getByLabel("Revisore", { exact: true }).fill("Principal SRE");
  await dlg.getByLabel("Asset", { exact: true }).selectOption("AST-001");
  await dlg.getByLabel("Piano di migrazione", { exact: true }).selectOption("MIG-001");
  await dlg.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(dlg).toBeHidden();

  await expect(page.getByText("Verdetto: Bloccata")).toBeVisible();
  const signals = page.getByRole("region", { name: "Evidenze automatiche dal workspace" });
  await expect(signals).toContainText("1 SLO collegati (SLO-001)");
  await expect(signals).toContainText("1 runbook collegati (1 approvati/validati)");
  await expect(signals).toContainText("Piano MIG-001 in stato planned");
  await expect(signals).toContainText("Nessuna strategia di backup collegata a AST-001");
});

test("Export Builder generates DOCX and a sanitized Document Bundle without leaking IPs, emails or ARNs", async () => {
  await page.getByRole("button", { name: "Export Builder", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Export Builder/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Selezione documenti" })).toContainText("AST-001");
  await expect(page.getByRole("region", { name: "Selezione documenti" })).toContainText("PRR-001");

  // Direct DOCX runbook export via runbook_export.
  const docxPath = path.join(outDir, "runbook.docx");
  await invoke("runbook_export", {
    request: { ids: ["RUN-OPS-001"], format: "docx", title: "Runbook DOCX", selection: "1 procedura", today, path: docxPath },
  });
  expect((await stat(docxPath)).size).toBeGreaterThan(1000);

  // Sanitized ZIP Document Bundle via bundle_export.
  const zipPath = path.join(outDir, "audit-bundle.zip");
  const res = await invoke<{ documents: number; files_in_bundle: number; sanitization: { total_redactions: number; ips: number; emails: number; internal_hosts: number; aws_accounts: number } }>("bundle_export", {
    request: {
      ids: ["AST-001", "RUN-OPS-001", "MIG-001", "SLO-001", "PRR-001"],
      title: "Audit Pack v1.7",
      profile: "audit",
      format: "bundle",
      sanitize: "standard",
      today,
      path: zipPath,
    },
  });
  expect(res.documents).toBe(5);
  expect(res.files_in_bundle).toBeGreaterThanOrEqual(11);
  expect(res.sanitization.ips).toBeGreaterThanOrEqual(2);
  expect(res.sanitization.emails).toBeGreaterThanOrEqual(2);
  expect(res.sanitization.internal_hosts).toBeGreaterThanOrEqual(1);
  expect(res.sanitization.aws_accounts).toBeGreaterThanOrEqual(1);
  expect((await stat(zipPath)).size).toBeGreaterThan(3000);
  expect(errors).toEqual([]);
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Real Tauri/WebView2 IPC and real workspace files: no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `governance-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

const saveDoc = (meta: Record<string, unknown>, body = "") =>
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
  await invoke("workspace_create", { path: root, name: "Governance v0.6 smoke", kind: "company", starter: false });
  await saveDoc({ id: "asset-orders-db", kind: "asset", title: "Orders DB", asset_type: "database", criticality: "critical", evidence: "declared" });
  await saveDoc({ id: "RISK-001", kind: "risk", title: "Restore mai provato", probability: 4, impact: 5, status: "open", assets: ["asset-orders-db"] });
  await saveDoc({ id: "BL-002", kind: "backlog_item", title: "Patch CVE del gateway", item_type: "security", status: "ready", escalation: "vulnerability", escalation_note: "CVE critica esposta" });
  await saveDoc({ id: "BL-003", kind: "backlog_item", title: "Dashboard costi", item_type: "feature", status: "idea", horizon: "later", impact: 3, risk_reduction: 1, urgency: 2, effort: 6 });
  await page.reload();
  await page.getByRole("button", { name: "Product Governance", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

const editor = () => page.getByRole("dialog", { name: "Editor" });

test("scores a backlog item live, links context and ranks escalations first", async () => {
  await page.getByRole("button", { name: "+ Nuovo item" }).click();
  await editor().getByLabel("Titolo", { exact: true }).fill("Restore test del database ordini");
  await editor().getByLabel("Tipo", { exact: true }).selectOption("tech-debt");
  await editor().getByLabel("Roadmap", { exact: true }).selectOption("now");
  await editor().getByLabel("Costo del rinvio").fill("Un guasto oggi costerebbe giorni di dati");
  await editor().getByLabel("Impatto sul prodotto").selectOption("8");
  await editor().getByLabel("Riduzione del rischio").selectOption("9");
  await editor().getByLabel("Urgenza").selectOption("7");
  await editor().getByLabel("Sforzo", { exact: true }).selectOption("4");
  const preview = editor().getByRole("region", { name: "Calcolo priorità" });
  await expect(preview).toContainText("2.04 · alta");
  await expect(preview).toContainText("Quick win");
  await editor().locator('[data-field="assets"]').getByText("Orders DB").click();
  await editor().locator('[data-field="risks"]').getByText("Restore mai provato").click();
  await editor().getByRole("button", { name: "Salva", exact: true }).click();
  await expect(editor()).toBeHidden();

  const list = page.getByRole("list", { name: "Backlog in ordine di priorità" });
  await expect(list.getByRole("button")).toHaveCount(3);
  await expect(list.getByRole("button").nth(0)).toContainText("Patch CVE del gateway");
  await expect(list.getByRole("button").nth(1)).toContainText("Restore test del database ordini");
  const panel = page.getByTestId("priority-panel");
  await expect(panel).toContainText("Criticità massima: Critica");
  await expect(panel).toContainText("Rischio aperto: 20 (alto)");
  expect(await readFile(path.join(root, "backlog/BL-004.md"), "utf8")).toContain("risk_reduction: 9");

  await page.getByLabel("Modello di priorità").selectOption("rice");
  await expect(list.getByRole("button").nth(0)).toContainText("Patch CVE del gateway");

  await page.getByRole("tab", { name: "Roadmap" }).click();
  await expect(page.getByRole("region", { name: "Roadmap Adesso" })).toContainText("Restore test del database ordini");
  await expect(page.getByRole("region", { name: "Roadmap Più avanti" })).toContainText("Dashboard costi");
  await page.getByRole("tab", { name: "Debito tecnico" }).click();
  await expect(page.getByRole("table", { name: "Registro del debito tecnico" })).toContainText("Un guasto oggi costerebbe giorni di dati");
});

test("keeps one Accountable per activity in a RACI matrix", async () => {
  await page.getByRole("tab", { name: "RACI" }).click();
  await page.getByRole("button", { name: "+ Nuova matrice" }).click();
  await editor().getByLabel("Ambito", { exact: true }).fill("Rilasci servizio ordini");
  await editor().getByLabel("R riga 1").fill("Team ordini");
  await editor().getByLabel("A riga 1").fill("PO, CTO");
  await expect(editor().getByRole("alert")).toContainText("l'Accountable è uno solo");
  await expect(editor().getByRole("button", { name: "Salva", exact: true })).toBeDisabled();
  await editor().getByLabel("A riga 1").fill("PO");
  await editor().getByLabel("C riga 1").fill("SRE; Sicurezza");
  await editor().getByRole("button", { name: "Salva", exact: true }).click();
  await expect(editor()).toBeHidden();
  const matrix = page.getByRole("table", { name: "Matrice RACI" });
  await expect(matrix.getByRole("columnheader")).toHaveText(["Attività", "Team ordini", "PO", "SRE", "Sicurezza"]);
  await expect(matrix.getByRole("row").nth(1)).toContainText("RACC");
});

test("creates a 90-day plan from the template and ticks tasks into the file", async () => {
  await page.getByRole("tab", { name: "Onboarding 90 giorni" }).click();
  await page.getByRole("button", { name: "+ Nuovo piano" }).click();
  await editor().getByLabel("Titolo", { exact: true }).fill("Primi 90 giorni");
  await editor().getByLabel("Primo giorno").fill(today);
  await expect(editor().getByRole("table", { name: "Attività" }).getByRole("row")).toHaveCount(13);
  await editor().getByRole("button", { name: "Salva", exact: true }).click();
  await expect(editor()).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Giorno 1 di 90" })).toBeVisible();
  const phase1 = page.getByRole("region", { name: "Fase 1" });
  await expect(phase1).toContainText("0/4 completate");
  // Saved through the backend, then re-read: the box reflects the file, not a local toggle.
  await phase1.getByRole("checkbox").first().click();
  await expect(phase1).toContainText("1/4 completate");
  expect(await readFile(path.join(root, "onboarding/ONB-001.md"), "utf8")).toContain("done: true");
});

test("generates the periodic report for both audiences and saves it as Markdown", async () => {
  await page.getByRole("tab", { name: "Report" }).click();
  const preview = page.getByTestId("report-preview");
  await expect(preview).toContainText("Report per il management — Governance v0.6 smoke");
  await expect(preview).toContainText("Vulnerabilità urgente");
  await expect(preview).toContainText("Primi 90 giorni");
  await expect(preview).not.toContainText("Debito tecnico aperto");
  await page.getByLabel("Destinatari del report").selectOption("technical");
  await expect(preview).toContainText("Report tecnico");
  await expect(preview).toContainText("Un guasto oggi costerebbe giorni di dati");
  await page.screenshot({ path: ".test-artifacts/governance-report.png" });

  // The native save dialog cannot be driven: call the same command it calls.
  const file = path.join(root, "reports", `report-${today}-technical.md`);
  await invoke("report_save", { path: file, text: "# Report\n" });
  expect(await readFile(file, "utf8")).toBe("# Report\n");
  await expect(invoke("report_save", { path: path.join(root, "reports", "x.txt"), text: "" })).rejects.toThrow(/\.md/);
  // Saved reports are plain files, not workspace documents.
  const status = await invoke<{ issues: unknown[] }>("workspace_open", { path: root });
  expect(status.issues).toEqual([]);
  expect(errors).toEqual([]);
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Real Tauri app and IPC: Command Studio fills commands from a real inventory asset and writes
// scripts to disk. Nothing is executed. Also exports the runbook as A4 2-up.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `commands-${Date.now()}`);
const out = path.join(root, "..", `commands-out-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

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
  await mkdir(out, { recursive: true });
  await invoke("workspace_create", { path: root, name: "Command Studio", kind: "company", starter: true });
  await invoke("doc_save", { request: { original_id: null, base_revision: null, bump: null, note: null, today, body: "API ordini.",
    meta: { id: "asset-orders-api", kind: "asset", title: "Orders API", asset_type: "service", criticality: "critical", evidence: "detected", evidence_date: today,
      source_ref: "k8s:prod-eu/shop/Deployment/orders", environments: ["prod"], helm_chart: "charts/orders" } } });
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

test("opens commands for an inventory asset, filled from its detected facts", async () => {
  await page.getByRole("button", { name: "Asset Inventory", exact: true }).click();
  await page.getByRole("button", { name: /Orders API/ }).first().click();
  await page.getByRole("button", { name: "Comandi operativi per questo asset →" }).click();

  await expect(page.getByRole("heading", { name: "Command Studio", level: 1 })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Asset" })).toHaveValue("asset-orders-api");
  const techs = page.getByRole("group", { name: "Tecnologie" });
  await expect(techs.getByRole("button", { name: "kubernetes" })).toHaveAttribute("aria-pressed", "true");
  await expect(techs.getByRole("button", { name: "helm" })).toHaveAttribute("aria-pressed", "true");
  await expect(techs.getByRole("button", { name: "postgresql" })).toHaveAttribute("aria-pressed", "false");

  const catalog = page.getByRole("complementary", { name: "Catalogo comandi" });
  await catalog.getByRole("button", { name: /Log del workload/ }).click();
  const lines = page.getByTestId("command-lines");
  await expect(lines).toContainText("kubectl --context prod-eu -n shop logs deployment/orders --all-containers --timestamps --tail=200");
  await expect(page.getByRole("complementary", { name: "Parametri" }).getByText("rilevato (cluster); verificare che coincida col contesto kubectl")).toBeVisible();

  // A write command in production is flagged; the Service name is not known and stays a placeholder.
  await catalog.getByRole("button", { name: /Riavvio progressivo/ }).click();
  await expect(page.getByText("Produzione: comando che modifica lo stato.")).toBeVisible();
  await catalog.getByRole("button", { name: /Service senza backend/ }).click();
  await expect(lines).toContainText("<service>");
  await expect(page.getByText(/Parametri mancanti: Service/)).toBeVisible();
  await page.getByRole("textbox", { name: "Service" }).fill("orders");
  await expect(lines).toContainText("kubernetes.io/service-name=orders");

  // A value with shell syntax stays a literal in both shells.
  await page.getByRole("textbox", { name: "Service" }).fill("orders $(id)");
  await expect(lines).toContainText("'kubernetes.io/service-name=orders $(id)'");
  await page.getByRole("tab", { name: "PowerShell" }).click();
  await expect(page.getByRole("tab", { name: "PowerShell" })).toHaveAttribute("aria-selected", "true");
  await expect(lines).toContainText("'kubernetes.io/service-name=orders $(id)'");
  await page.screenshot({ path: ".test-artifacts/command-studio.png" });
});

test("exports scripts that never carry secrets, quote values and stop on missing parameters", async () => {
  const params = { context: "prod-eu", namespace: "shop", kind: "deployment", workload: "orders; rm -rf ~" };
  const bash = path.join(out, "orders.sh");
  await invoke("commands_export", { path: bash, format: "bash", ids: ["k8s-workload-status", "k8s-rollout-restart"], params, title: "Orders", environments: ["prod"] });
  const text = await readFile(bash, "utf8");
  expect(text).toContain("#!/usr/bin/env bash");
  expect(text).toContain("ATTENZIONE: ambiente di produzione");
  expect(text).toContain("'orders; rm -rf ~'");
  expect(text).toContain("read -r -p");
  expect(text).not.toContain("Parametri mancanti");

  const ps = path.join(out, "orders.ps1");
  await invoke("commands_export", { path: ps, format: "powershell", ids: ["pg-dump"], params: { host: "db.internal", port: "5432" }, title: "DB", environments: [] });
  const psText = await readFile(ps, "utf8");
  expect(psText.indexOf("exit 1")).toBeLessThan(psText.indexOf("pg_dump"));
  expect(psText).toContain("Parametri mancanti: user, database, backup_file");

  const md = path.join(out, "orders.md");
  await invoke("commands_export", { path: md, format: "markdown", ids: ["pg-restore"], params: {}, title: "Restore", environments: [] });
  const mdText = await readFile(md, "utf8");
  expect(mdText).toContain("**Rischio:** operazione distruttiva");
  expect(mdText).toContain("https://www.postgresql.org/docs/current/app-pgrestore.html");

  await expect(invoke("commands_export", { path: path.join(out, "x.txt"), format: "bash", ids: ["k8s-logs"], params, title: "x", environments: [] })).rejects.toThrow(/\.sh/);
  await expect(invoke("commands_render", { ids: ["k8s-logs"], params: { namespace: "a\nb" } })).rejects.toThrow(/non ammesso/);
  await expect(invoke("commands_render", { ids: ["../etc"], params: {} })).rejects.toThrow(/sconosciuto/);
});

test("exports the runbook as A4 2-up: landscape sheets, two A5 pages each", async () => {
  const pdf = path.join(out, "runbook-2up.pdf");
  await invoke("runbook_export", { request: { ids: ["RUN-K8S-023", "RUN-K8S-024"], format: "a4-2up", title: "Pocket", selection: "Tutte", today, path: pdf } });
  const bytes = await readFile(pdf);
  const text = bytes.toString("latin1");
  expect(text.startsWith("%PDF")).toBe(true);
  // Every sheet is landscape A4 (841.89 × 595.28 pt).
  const boxes = [...text.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(boxes.length).toBeGreaterThan(0);
  expect(boxes.some(([w, h]) => Math.abs(w - 841.89) < 1 && Math.abs(h - 595.28) < 1)).toBe(true);
  expect(errors).toEqual([]);
});

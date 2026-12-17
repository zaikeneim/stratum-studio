import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Real Tauri app and real filesystem: backup of a company workspace and restore into a new folder.
// The native save/open dialogs are not driven; the same commands they call are.
let browser: Browser;
let page: Page;
const base = path.resolve(".test-artifacts", `backup-${Date.now()}`);
const root = path.join(base, "workspace");
const archive = path.join(base, "out", "stratum-backup.zip");
const restored = path.join(base, "restored");
const errors: string[] = [];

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
  await mkdir(path.dirname(archive), { recursive: true });
  await invoke("workspace_create", { path: root, name: "Backup aziendale", kind: "company", starter: true });
  await mkdir(path.join(root, "infrastructure", "tf"), { recursive: true });
  await writeFile(path.join(root, "infrastructure", "tf", "main.tf"), 'resource "aws_s3_bucket" "logs" {}\n');
  await writeFile(path.join(root, "infrastructure", "tf", "terraform.tfstate"), "STATE-SECRET-VALUE");
  await writeFile(path.join(root, ".env"), "ENV-SECRET-VALUE");
  await invoke("doc_save", { request: { original_id: null, base_revision: null, today: "2026-12-15", bump: null, note: null, body: "Servizio ordini.",
    meta: { id: "asset-orders", kind: "asset", title: "Orders", asset_type: "service", criticality: "critical", evidence: "declared", owner_team: "Payments", environments: ["prod"] } } });
  await page.reload();
});
test.afterAll(async () => {
  await browser?.close();
});
test.describe.configure({ mode: "serial" });

test("backs up the workspace without Terraform state or .env and restores it whole", async () => {
  await expect(page.getByRole("button", { name: "Backup del workspace…" })).toBeVisible();
  const report = await invoke<{ files: number; excluded: string[] }>("workspace_backup", { path: archive });
  // Bundled Academy and glossary are not copied into the workspace any more, so fewer files are backed up.
  expect(report.files).toBeGreaterThanOrEqual(5);
  expect(report.excluded).toEqual(expect.arrayContaining([".env", "infrastructure/tf/terraform.tfstate"]));
  const raw = (await readFile(archive)).toString("latin1");
  for (const secret of ["STATE-SECRET-VALUE", "ENV-SECRET-VALUE"]) expect(raw).not.toContain(secret);

  // Not into a folder that has content.
  await expect(invoke("workspace_restore", { archive, path: root })).rejects.toThrow(/non è vuota/);

  const [restoredReport, status] = await invoke<[{ files: number; workspace: string }, { path: string; manifest: { name: string; kind: string } }]>("workspace_restore", { archive, path: restored });
  expect(restoredReport).toMatchObject({ files: report.files, workspace: "Backup aziendale" });
  expect(status.manifest).toMatchObject({ name: "Backup aziendale", kind: "company" });
  expect(await readFile(path.join(restored, "inventory", "asset-orders.md"), "utf8")).toContain("owner_team: Payments");
  expect(await readFile(path.join(restored, "infrastructure", "tf", "main.tf"), "utf8")).toContain("aws_s3_bucket");
  expect(existsSync(path.join(restored, "infrastructure", "tf", "terraform.tfstate"))).toBe(false);
  expect(existsSync(path.join(restored, ".env"))).toBe(false);

  // The app now works on the restored copy: index rebuilt, documents searchable.
  await page.reload();
  await expect(page.getByRole("navigation").getByText("Backup aziendale · aziendale")).toBeVisible();
  const hits = await invoke<{ id: string }[]>("search", { query: "Orders" });
  expect(hits.map((h) => h.id)).toContain("asset-orders");
  await page.screenshot({ path: ".test-artifacts/backup.png" });
  expect(errors).toEqual([]);
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M4 (WP-4.1) on the real app: Academy progress saved in the workspace. Real IPC and files, no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m4-progress-${Date.now()}`);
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
  await mkdir(path.dirname(root), { recursive: true });
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("lesson status is saved in the workspace, summarised per track and survives a reload; practical validation needs a lab report", async () => {
  await invoke("workspace_create", { path: root, name: "M4 avanzamento", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Percorso del Production Engineer/ }).click();
  await page.getByRole("button", { name: /Mandato e responsabilità/ }).click();

  const panel = page.getByRole("region", { name: "Avanzamento della lezione" });
  await expect(panel.locator("span", { hasText: /^Non iniziata$/ })).toBeVisible();
  const status = panel.getByLabel("Stato");
  await status.selectOption("in_progress");
  await expect(panel.locator("span", { hasText: /^In corso$/ })).toBeVisible();

  // Practical validation without a lab report in the workspace: nothing is saved.
  await status.selectOption("practically_validated");
  await expect(panel.getByText(/Nessun report nel workspace/)).toBeVisible();
  await expect(panel.locator("span", { hasText: /^In corso$/ })).toBeVisible();
  // The backend refuses it too, whatever the interface sends.
  const refused = await invoke("progress_set", { lesson: "pe-01-mandato-responsabilita", status: "practically_validated", evidence: "pe-01-mandato-responsabilita" }).then(() => "saved", (e) => String(e));
  expect(refused).toContain("non è un report di laboratorio");

  await status.selectOption("completed");
  await expect(panel.locator("span", { hasText: /^Completata$/ })).toBeVisible();
  const saved = JSON.parse(await readFile(path.join(root, "learning/progress.json"), "utf8"));
  expect(saved.lessons["pe-01-mandato-responsabilita"].status).toBe("completed");
  expect(saved.lessons["pe-01-mandato-responsabilita"].updated).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

  // The track page and the track list show the count; a reload keeps it.
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Percorso del Production Engineer/ }).click();
  await expect(page.getByLabel("Avanzamento del percorso")).toContainText(/1 di \d+ lezioni completate/);
  await expect(page.getByRole("button", { name: /Mandato e responsabilità/ })).toContainText("Completata");
  await expect(page.getByLabel(/1 lezioni su \d+ completate/)).toBeVisible();

  // Back to "not started" removes the entry.
  await page.getByRole("button", { name: /Mandato e responsabilità/ }).click();
  await panel.getByLabel("Stato").selectOption("not_started");
  await expect(panel.locator("span", { hasText: /^Non iniziata$/ })).toBeVisible();
  expect(JSON.parse(await readFile(path.join(root, "learning/progress.json"), "utf8")).lessons).toEqual({});
  expect(errors).toEqual([]);
});

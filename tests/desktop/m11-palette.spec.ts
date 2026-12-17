import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M1.1 (WP-1.9) on the real app: Command Palette with actions, recents, type filters, acronyms.
// Real IPC, real files, real validation in Rust; no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m11-palette-${Date.now()}`);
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
  await invoke("workspace_create", { path: root, name: "M1.1 palette", kind: "company", starter: true });
  await page.evaluate(() => { localStorage.setItem("stratum-theme", "light"); localStorage.removeItem("stratum-nav-collapsed"); });
  await page.reload();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial", timeout: 90_000 });

test("Ctrl+K runs actions, remembers recent places, filters by type and finds documents by acronym", async () => {
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  const box = page.getByRole("combobox", { name: "Ricerca globale", exact: true });
  const options = palette.getByRole("option");
  // The workspace must be open (sidebar shown) before Ctrl+K is active.
  await expect(page.getByRole("button", { name: "Architecture Studio", exact: true })).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(box).toBeFocused();

  // Fuzzy: "arch st" finds the section; Enter opens it.
  await box.fill("arch st");
  await expect(options.first()).toContainText("Vai a Architecture Studio");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByRole("button", { name: "Crea demo", exact: true })).toBeVisible();

  // Empty query: recent places first.
  await page.keyboard.press("Control+k");
  await expect(palette.getByText("Recenti")).toBeVisible();
  await expect(options.first()).toContainText("Architecture Studio");

  // A keyword finds an action whose label does not contain it.
  await box.fill("restore");
  await expect(palette.getByRole("option", { name: /Vai a Backup & DR/ })).toBeVisible();

  // Acronyms: "k8s" finds documents that only say Kubernetes; type chips narrow the list.
  await box.fill("k8s");
  await expect(palette.getByRole("option").filter({ hasText: /Kubernetes/i }).first()).toBeVisible();
  const kindChip = palette.getByRole("group", { name: "Filtra per tipo" }).getByRole("button").nth(2);
  const kind = (await kindChip.textContent())!;
  await kindChip.click();
  await expect(kindChip).toHaveAttribute("aria-pressed", "true");
  for (const label of await options.allTextContents()) expect(label).toContain(kind);
  await palette.getByRole("button", { name: "Azioni", exact: true }).click();
  for (const label of await options.allTextContents()) expect(label.includes(kind) && !label.startsWith("Vai a")).toBe(false);

  // Create actions open the editor; theme actions apply at once.
  await palette.getByRole("button", { name: "Tutto", exact: true }).click();
  await box.fill("nuovo rischio");
  await expect(options.first()).toContainText("Nuovo rischio");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Nuovo rischio").first()).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await page.keyboard.press("Control+k");
  await box.fill("tema scuro");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.keyboard.press("Control+k");
  await box.fill("tema chiaro");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  expect(errors).toEqual([]);
});

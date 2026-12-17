import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M1 on the real app: node names visible in both themes, inline rename,
// node editing from canvas and keyboard, grouped navigation. Real IPC and files, no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m1-${Date.now()}`);
const errors: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

/** WCAG contrast ratio between the name text and its node background. */
async function nameContrast(name: string): Promise<number> {
  return page.evaluate((name) => {
    const el = Array.from(document.querySelectorAll(".react-flow__node div")).find((d) => d.textContent === name) as HTMLElement;
    const node = el.closest(".react-flow__node") as HTMLElement;
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = (c: string) => {
      const [r, g, b] = rgb(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(getComputedStyle(el).color), lum(getComputedStyle(node).backgroundColor)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, name);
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
  await invoke("workspace_create", { path: root, name: "M1 canvas", kind: "company", starter: false });
  await page.evaluate(() => localStorage.removeItem("stratum-nav-collapsed"));
  await page.reload();
});
test.afterAll(async () => {
  await page.evaluate(() => { localStorage.setItem("stratum-theme", "light"); localStorage.removeItem("stratum-nav-collapsed"); }).catch(() => {});
  await browser?.close();
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("navigation is grouped by domain and a collapsed group stays collapsed", async () => {
  const toggle = page.getByRole("button", { name: /Operations & Reliability/ });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("group", { name: "Operations & Reliability" }).getByRole("button", { name: "Command Studio" })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Command Studio", exact: true })).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: /Operations & Reliability/ })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: /Operations & Reliability/ }).click();
  await expect(page.getByRole("button", { name: "Command Studio", exact: true })).toBeVisible();
  // Every entry carries a decorative icon; the accessible name stays the text alone.
  await expect(page.getByRole("button", { name: "Command Studio", exact: true }).locator("svg[aria-hidden]")).toHaveCount(1);
});

test("names are dominant and readable in light and dark mode; inline rename persists", async () => {
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  const api = editor.locator(".react-flow__node").filter({ hasText: "Orders API" });
  await expect(api).toBeVisible();
  expect(await nameContrast("Orders API")).toBeGreaterThanOrEqual(4.5);
  // The icon follows the operational type: a service and a database get different glyphs.
  const glyph = (name: string) => editor.locator(".react-flow__node").filter({ hasText: name }).locator("svg[aria-hidden]").first().getAttribute("class");
  expect(await glyph("Orders API")).toContain("lucide-server");
  expect(await glyph("Orders DB")).toContain("lucide-database");

  // Double click on the name: inline rename, Enter commits, Escape cancels.
  await api.getByText("Orders API", { exact: true }).dblclick();
  const rename = editor.getByLabel("Nuovo nome elemento");
  await rename.fill("demo-api");
  await rename.press("Enter");
  await expect(editor.locator(".react-flow__node").filter({ hasText: "demo-api" })).toBeVisible();
  await expect(editor.getByLabel("Nome elemento", { exact: true })).toHaveValue("demo-api");
  await editor.locator(".react-flow__node").filter({ hasText: "demo-api" }).getByText("demo-api", { exact: true }).dblclick();
  await editor.getByLabel("Nuovo nome elemento").fill("scartato");
  await editor.getByLabel("Nuovo nome elemento").press("Escape");
  await expect(editor).toBeVisible();
  await expect(editor.locator(".react-flow__node").filter({ hasText: "scartato" })).toHaveCount(0);

  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(editor).toBeHidden();
  expect(await readFile(path.join(root, "architecture/arch-1.md"), "utf8")).toContain("name: demo-api");

  // Dark mode: same check on the saved view after reopening.
  await page.evaluate(() => localStorage.setItem("stratum-theme", "dark"));
  await page.reload();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await expect(page.locator(".react-flow__node").filter({ hasText: "demo-api" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  expect(await nameContrast("demo-api")).toBeGreaterThanOrEqual(4.5);
  expect(await nameContrast("Orders DB")).toBeGreaterThanOrEqual(4.5);
});

test("elements are duplicated, copied, pasted, renamed from the menu and deleted with Canc; undo restores", async () => {
  await page.getByRole("button", { name: "Modifica diagramma" }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  const nodes = editor.locator(".react-flow__node");
  await expect(nodes).toHaveCount(3);
  const db = nodes.filter({ has: page.getByText("Orders DB", { exact: true }) });

  await db.click();
  await page.keyboard.press("Control+d");
  await expect(nodes).toHaveCount(4);
  await expect(nodes.filter({ hasText: "Orders DB (copia)" })).toBeVisible();

  // The selected copy sits on top, 40 px down and right: pick the original by its uncovered corner.
  await db.click({ position: { x: 12, y: 12 } });
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(nodes).toHaveCount(5);

  // Context menu: rename opens the inline field.
  await nodes.filter({ hasText: "Orders DB (copia)" }).first().click({ button: "right", position: { x: 12, y: 12 } });
  const menu = page.getByRole("menu", { name: "Menu elemento" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: /Rinomina/ }).click();
  await editor.getByLabel("Nuovo nome elemento").fill("Orders DB replica");
  await editor.getByLabel("Nuovo nome elemento").press("Enter");
  await expect(nodes.filter({ hasText: "Orders DB replica" })).toBeVisible();

  // Canc deletes the picked element; undo brings it back with the same name.
  await nodes.filter({ hasText: "Orders DB replica" }).click();
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(4);
  await editor.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("Control+z");
  await expect(nodes.filter({ hasText: "Orders DB replica" })).toBeVisible();

  // Canc in a form field edits text, not the diagram.
  await editor.getByLabel("Elemento selezionato", { exact: true }).selectOption("db");
  await editor.getByLabel("Nome elemento", { exact: true }).click();
  await page.keyboard.press("Delete");
  await expect(nodes).toHaveCount(5);

  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  await editor.getByRole("button", { name: "Scarta modifiche" }).click();
  await expect(editor).toBeHidden();
  expect(errors).toEqual([]);
});

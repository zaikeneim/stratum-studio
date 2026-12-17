import { test, expect, chromium, type Browser, type Locator, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M1.1 (WP-1.7) on the real app: groups and containers on the architecture canvas.
// Real IPC, real files, real validation in Rust; no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m11-groups-${Date.now()}`);
const errors: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

/** True when `inner`'s box lies inside `outer`'s box on screen. */
async function inside(inner: Locator, outer: Locator): Promise<boolean> {
  const [a, b] = [await inner.boundingBox(), await outer.boundingBox()];
  return !!a && !!b && a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;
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
  await invoke("workspace_create", { path: root, name: "M1.1 gruppi", kind: "company", starter: false });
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

test("a selection is wrapped in a cluster, nested groups follow kind rules, drag changes membership, folding summarises links", async () => {
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  const node = (name: string) => editor.locator(".react-flow__node-c4").filter({ hasText: name });
  const group = (name: string) => editor.locator(".react-flow__node-group").filter({ hasText: name });
  await expect(node("Orders API")).toBeVisible();

  // Ctrl+click selects both, then the group is drawn around them.
  await node("Orders API").click();
  await node("Orders DB").click({ modifiers: ["Control"] });
  await expect(editor.getByText("2 elementi selezionati")).toBeVisible();
  await editor.getByLabel("Aggiungi gruppo").selectOption("cluster");
  await expect(group("Cluster 1")).toBeVisible();
  expect(await inside(node("Orders API"), group("Cluster 1"))).toBe(true);
  expect(await inside(node("Orders DB"), group("Cluster 1"))).toBe(true);
  await editor.getByLabel("Nome gruppo").fill("EKS prod");
  await expect(group("EKS prod")).toBeVisible();

  // A namespace cannot sit in a cloud; it can sit in the cluster.
  await editor.getByLabel("Aggiungi gruppo").selectOption("cloud");
  await expect(group("Cloud 1")).toBeVisible();
  await editor.getByLabel("Aggiungi gruppo").selectOption("namespace");
  await expect(group("Namespace 1")).toBeVisible();
  const parent = editor.getByLabel("Contenuto in");
  await expect(parent.locator("option", { hasText: "Cloud 1" })).toBeDisabled();
  await expect(parent.locator("option", { hasText: "EKS prod" })).toBeEnabled();

  // Dragging an element into a box makes it part of that group (the view fits the new box first).
  const pane = editor.locator(".react-flow__pane");
  await expect.poll(() => inside(group("Namespace 1"), pane)).toBe(true);
  const box = (await group("Namespace 1").boundingBox())!;
  const from = (await node("Cliente").boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await node("Cliente").click();
  await expect(editor.getByLabel("Gruppo dell'elemento")).toHaveValue("namespace-1");
  // Dragged out again: back to no group.
  const out = (await node("Cliente").boundingBox())!;
  const free = (await pane.boundingBox())!;
  await page.mouse.move(out.x + 40, out.y + 30);
  await page.mouse.down();
  await page.mouse.move(free.x + 60, free.y + free.height - 60, { steps: 12 });
  await page.mouse.up();
  await node("Cliente").click();
  await expect(editor.getByLabel("Gruppo dell'elemento")).toHaveValue("");

  // Folding the cluster hides its elements; the link from Cliente is drawn once, to the box.
  await editor.getByRole("button", { name: "Comprimi EKS prod" }).click();
  await expect(group("EKS prod")).toContainText("2 elementi compressi");
  await expect(node("Orders API")).toBeHidden();
  await expect(editor.locator(".react-flow__edge").filter({ hasText: "1 relazione" })).toHaveCount(1);
  await editor.getByRole("button", { name: "Espandi EKS prod" }).click();
  await expect(node("Orders API")).toBeVisible();

  // Hierarchical layout keeps the content inside its group.
  await editor.getByRole("button", { name: "Layout automatico" }).click();
  await expect(editor.getByRole("button", { name: "Layout automatico" })).toBeEnabled();
  await expect.poll(() => inside(node("Orders API"), group("EKS prod"))).toBe(true);
  expect(await inside(node("Orders DB"), group("EKS prod"))).toBe(true);

  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(editor).toBeHidden();
  const file = await readFile(path.join(root, "architecture/arch-1.md"), "utf8");
  expect(file).toMatch(/groups:/);
  expect(file).toMatch(/kind: cluster/);
  expect(file).toMatch(/group: cluster-1/);
  expect(errors).toEqual([]);
});

test("a failing group takes down its elements and their dependents; removing a group keeps its content", async () => {
  await page.getByLabel("Dettaglio elemento", { exact: true }).selectOption("cluster-1");
  const details = page.getByLabel("Dettaglio gruppo selezionato");
  await expect(details).toContainText("2 elementi: Orders API, Orders DB");
  await details.getByRole("button", { name: "Simula guasto del gruppo" }).click();
  await expect(details.getByLabel("Blast radius")).toContainText("Cliente · diretto");
  await expect(page.locator(".react-flow__node-c4").filter({ hasText: "Orders DB" })).toContainText("Guasto simulato");

  await page.getByRole("button", { name: "Modifica diagramma" }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  await editor.locator(".react-flow__node-group").filter({ hasText: "EKS prod" }).getByText("EKS prod", { exact: true }).click();
  await page.keyboard.press("Delete");
  await expect(editor.locator(".react-flow__node-group").filter({ hasText: "EKS prod" })).toHaveCount(0);
  await expect(editor.locator(".react-flow__node-c4").filter({ hasText: "Orders API" })).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(editor.locator(".react-flow__node-group").filter({ hasText: "EKS prod" })).toBeVisible();
  // Undo brought the draft back to the saved file: closing asks nothing.
  await expect(editor.getByText("Solo file locali · Bozza")).toBeVisible();
  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(editor).toBeHidden();
  expect(errors).toEqual([]);
});

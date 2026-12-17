import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

// Real Tauri/WebView2 IPC and real workspace files: no frontend/backend mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-v21-${Date.now()}`);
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

test("a workspace without starter content still has the bundled Academy and glossary", async () => {
  // Independent of the order of the suite: create through IPC, then reload into the new workspace.
  await invoke("workspace_create", { path: root, name: "v2.1 relations", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await expect(page.getByRole("button", { name: /Percorso del Production Engineer/ })).toBeVisible();
  await page.getByRole("button", { name: /Percorso del Production Engineer/ }).click();
  await expect(page.getByRole("button", { name: /Simulazioni aziendali/ })).toBeVisible();
  await page.getByRole("button", { name: /Mandato e responsabilità/ }).click();
  await expect(page.getByRole("heading", { name: "Autovalutazione" })).toBeVisible();
  await expect(page.getByText(/Integrato in Stratum/)).toBeVisible();

  await page.getByRole("button", { name: "Glossario", exact: true }).click();
  await page.getByRole("button", { name: "Quorum", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Rilevanza operativa" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Personalizza nel workspace" })).toBeVisible();
  // Nothing was copied into the workspace: the content is bundled.
  expect(await readdir(root)).not.toContain("glossary");
  expect(errors).toEqual([]);
});

test("relations are selected, reversed, retyped, reconnected and deleted on the canvas", async () => {
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  await expect(editor).toBeVisible();
  const edges = editor.locator(".react-flow__edge");
  await expect(edges).toHaveCount(2);
  const persist = editor.locator(".react-flow__edge").filter({ hasText: "Legge / scrive" });

  // Click selects and highlights; the side panel follows.
  await persist.locator(".react-flow__edge-textwrapper").click();
  await expect(editor.getByLabel("Relazione selezionata", { exact: true })).toHaveValue("persist");
  await expect(persist).toHaveText(/● Legge/);

  // Right click: context menu, invert direction.
  await persist.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Menu relazione" });
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: /Inverti direzione/ }).click();
  await expect(menu).toBeHidden();
  await expect(editor.getByLabel("Origine", { exact: true })).toHaveValue("db");
  await expect(editor.getByLabel("Destinazione", { exact: true })).toHaveValue("api");

  // Change kind and target from the menu.
  await persist.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Cambia tipo di relazione" }).selectOption("routing");
  await expect(editor.getByLabel("Tipo di relazione", { exact: true })).toHaveValue("routing");
  await expect(editor.getByText(/instrada il traffico verso la destinazione/)).toBeVisible();
  await menu.getByRole("menuitem", { name: "Cambia destinazione" }).selectOption("customer");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(editor.getByLabel("Destinazione", { exact: true })).toHaveValue("customer");

  // Undo restores the target in one step.
  await editor.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("Control+z");
  await persist.locator(".react-flow__edge-textwrapper").click();
  await expect(editor.getByLabel("Destinazione", { exact: true })).toHaveValue("api");

  // Double click focuses the label field.
  await persist.locator(".react-flow__edge-textwrapper").dblclick();
  await expect(editor.getByLabel("Etichetta relazione", { exact: true })).toBeFocused();
  await editor.getByLabel("Etichetta relazione", { exact: true }).fill("Instrada verso i Pod");
  await editor.getByLabel("Protocollo relazione", { exact: true }).fill("HTTP");
  await editor.getByLabel("Porta relazione", { exact: true }).fill("8080");

  // Drag the target end onto another node to reconnect.
  const request = editor.locator(".react-flow__edge").filter({ hasText: "Invia ordine" });
  await request.locator(".react-flow__edge-textwrapper").click();
  const updater = request.locator(".react-flow__edgeupdater-target");
  const from = await updater.boundingBox();
  const to = await editor.locator(".react-flow__node").filter({ hasText: "Orders DB" }).locator(".react-flow__handle-left").boundingBox();
  expect(from && to).toBeTruthy();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(editor.getByLabel("Relazione selezionata", { exact: true })).toHaveValue("request");
  await expect(editor.getByLabel("Destinazione", { exact: true })).toHaveValue("db");

  // Canc deletes the selected relationship.
  await editor.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
  await request.locator(".react-flow__edge-textwrapper").click();
  await page.keyboard.press("Delete");
  await expect(edges).toHaveCount(1);

  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(editor).toBeHidden();
  const file = await readFile(path.join(root, "architecture/arch-1.md"), "utf8");
  expect(file).toContain("kind: routing");
  expect(file).toContain("label: Instrada verso i Pod");
  expect(file).toContain("port: 8080");
  expect(file).not.toContain("id: request");
  expect(errors).toEqual([]);
});

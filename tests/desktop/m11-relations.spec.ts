import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M1.1 (WP-1.8) on the real app: extended relationship semantics, legend layers, Kubernetes template.
// Real IPC, real files, real validation in Rust; no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m11-relations-${Date.now()}`);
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
  await invoke("workspace_create", { path: root, name: "M1.1 relazioni", kind: "company", starter: false });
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

test("a Kubernetes workload template, typed links with provenance, and legend layers that hide without changing the model", async () => {
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  const node = (name: string) => editor.locator(".react-flow__node-c4").filter({ hasText: name });
  await expect(node("Orders API")).toBeVisible();

  await editor.getByLabel("Inserisci modello").selectOption("k8s-workload");
  for (const name of ["Deployment", "ReplicaSet", "EndpointSlice", "Worker Node"]) await expect(node(name)).toBeVisible();
  await expect(editor.locator(".react-flow__node-group").filter({ hasText: "Namespace 1" })).toBeVisible();
  const controls = editor.locator('.react-flow__edge[aria-label^="Relazione Controlla"]');
  await expect(controls).toHaveCount(2);
  await expect(editor.locator('.react-flow__edge[aria-label^="Relazione Schedulato su"]')).toHaveCount(1);

  // The legend lists the kinds in the view; unticking one hides that layer only.
  await editor.getByText("Legenda e livelli").click();
  const layer = editor.getByRole("checkbox", { name: "Mostra relazioni Controlla" });
  await expect(editor.getByText("Controlla (2) · non propaga")).toBeVisible();
  await layer.uncheck();
  await expect(controls).toHaveCount(0);
  await expect(editor.locator('.react-flow__edge[aria-label^="Relazione Schedulato su"]')).toHaveCount(1);
  await layer.check();
  await expect(controls).toHaveCount(2);

  // Provenance, environment and note are part of the relationship.
  await editor.getByLabel("Relazione selezionata").selectOption({ label: "k8s-pod-1 · Gira su · k8s-worker-node-1" });
  await expect(editor.getByText(/gira sulla destinazione/)).toBeVisible();
  await editor.getByLabel("Provenienza").selectOption("verified");
  await editor.getByLabel("Ambiente della relazione").selectOption("prod");
  await editor.getByLabel("Nota relazione").fill("Affinità sul node pool applicativo");
  await expect(editor.locator('.react-flow__edge[aria-label*="(verificata)"]')).toHaveCount(1);

  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(editor).toBeHidden();
  const file = await readFile(path.join(root, "architecture/arch-1.md"), "utf8");
  for (const needle of ["kind: controls", "kind: schedules", "evidence: verified", "note: Affinità sul node pool applicativo", "kind: namespace"]) expect(file).toContain(needle);

  // The read view shows where each link comes from.
  await expect(page.getByRole("cell", { name: "Verificata · Affinità sul node pool applicativo" })).toBeVisible();
  expect(errors).toEqual([]);
});

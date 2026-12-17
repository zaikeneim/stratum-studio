import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, appendFile } from "node:fs/promises";
import path from "node:path";

// Real Tauri/WebView2 IPC and real workspace files: no frontend/backend mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-${Date.now()}`);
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

test("creates a real workspace, saves a C4 demo and reviews its production context", async () => {
  await page.getByLabel("Cartella (vuota o nuova)").fill(root);
  await page.getByLabel("Nome", { exact: true }).fill("Architecture v0.4 smoke");
  await page.getByRole("button", { name: "Crea", exact: true }).click();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Editor architettura" })).toBeVisible();
  await page.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo — Ordini (dati dimostrativi)" })).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(3);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await page.getByRole("tab", { name: "Review contestuale" }).click();
  await expect(page.getByText("Singola istanza dati", { exact: true })).toBeVisible();
  await expect(page.getByText("Restore senza evidenza", { exact: true })).toBeVisible();
  await expect(page.getByText("Critica", { exact: true }).first()).toBeVisible();
  expect(await readFile(path.join(root, "architecture/arch-1.md"), "utf8")).toContain("scenario: as-is");
  const dev = await invoke<{ severity: string; rule: string }[]>("architecture_review", {
    meta: { ...(await invoke<{ meta: object }>("doc_get", { id: "arch-1" })).meta, environment: "dev" },
  });
  expect(dev.find((f) => f.rule === "redundancy")?.severity).toBe("low");
});

test("copies a TO-BE, edits facts and graph, applies ELK layout and compares saved files", async () => {
  await page.getByRole("button", { name: "Crea alternativa TO-BE" }).click();
  await page.getByLabel("Titolo architettura", { exact: true }).fill("Demo proposta resiliente");
  await page.getByLabel("Elemento selezionato", { exact: true }).selectOption("db");
  await page.getByLabel("Istanze", { exact: true }).fill("3");
  await page.getByLabel("Ultimo restore test riuscito", { exact: true }).fill("2026-12-14");
  await page.getByRole("button", { name: "Aggiungi elemento", exact: true }).click();
  await page.getByLabel("Nome elemento", { exact: true }).fill("Worker demo");
  await page.getByRole("button", { name: "Aggiungi relazione", exact: true }).click();
  await page.getByLabel("Etichetta relazione", { exact: true }).fill("Consuma ordini");
  await page.getByRole("button", { name: "Layout automatico", exact: true }).click();
  await expect(page.getByRole("button", { name: "Layout automatico", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo proposta resiliente" })).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await page.getByRole("tab", { name: "Confronto con la baseline" }).click();
  await expect(page.getByText("Elemento db", { exact: true })).toBeVisible();
  await expect(page.getByText("Elemento node-1", { exact: true })).toBeVisible();
  await expect(page.getByText("Relazione rel-1", { exact: true })).toBeVisible();
  const base = await invoke<{ meta: { nodes: { id: string; facts?: { replicas?: number } }[] } }>("doc_get", { id: "arch-1" });
  expect(base.meta.nodes.find((n) => n.id === "db")?.facts?.replicas).toBe(1);
  await page.screenshot({ path: ".test-artifacts/architecture-comparison.png" });
});

test("refuses invalid graphs and stale saves without overwriting external edits", async () => {
  await page.getByRole("button", { name: "Modifica diagramma", exact: true }).click();
  await page.getByLabel("Elemento selezionato", { exact: true }).selectOption("db");
  await page.getByLabel("Nome elemento", { exact: true }).fill("");
  await expect(page.getByRole("alert")).toContainText("name obbligatorio");
  await expect(page.getByRole("button", { name: "Salva architettura", exact: true })).toBeDisabled();
  await page.getByLabel("Nome elemento", { exact: true }).fill("Database aggiornato");
  const file = path.join(root, "architecture/arch-1-to-be-1.md");
  await appendFile(file, "\nExternal edit preserved.\n");
  const external = await readFile(file, "utf8");
  await page.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("modificato fuori da Stratum");
  expect(await readFile(file, "utf8")).toBe(external);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByText("Scartare le modifiche?", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scarta modifiche", exact: true }).click();
});

test("records an ADR, validates acceptance and navigates its architecture reference", async () => {
  await page.getByRole("button", { name: "Decisioni (ADR)", exact: true }).click();
  await page.getByRole("button", { name: "Nuovo ADR", exact: true }).click();
  await page.getByLabel("Titolo", { exact: true }).fill("Replica demo");
  await page.getByLabel("Stato", { exact: true }).selectOption("accepted");
  await expect(page.getByRole("alert")).toContainText("accepted richiede decision");
  await page.getByLabel("Decisione", { exact: true }).fill("Tre istanze nel progetto dimostrativo");
  await page.getByLabel("Data decisione", { exact: true }).fill("2026-12-14");
  await page.locator('[data-field="architectures"]').getByRole("checkbox", { name: /Demo proposta resiliente/ }).check();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Replica demo", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "arch-1-to-be-1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo proposta resiliente", exact: true })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Ricerca globale", exact: true }).fill("Replica demo");
  await page.getByRole("option").filter({ hasText: "Replica demo" }).click();
  await expect(page.getByRole("heading", { name: "Replica demo", exact: true })).toBeVisible();
  expect(await readFile(path.join(root, "decisions/ADR-001.md"), "utf8")).toContain("status: accepted");
});

test("reopens persisted files and exposes no JavaScript errors", async () => {
  await page.getByRole("button", { name: "Chiudi workspace", exact: true }).click();
  await page.getByRole("button").filter({ hasText: root }).click();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("button", { name: /^↳ Demo proposta resiliente/ }).click(); // the list entry, not the sidebar "Recente" link
  await expect(page.locator(".react-flow__node")).toHaveCount(4);
  await page.getByLabel("Dettaglio elemento").selectOption("db");
  await expect(page.getByText("Istanze:", { exact: true })).toBeVisible();
  await expect(page.getByText("External edit preserved.", { exact: true })).toBeVisible();
  await page.screenshot({ path: ".test-artifacts/architecture-desktop.png" });
  expect(errors).toEqual([]);
});

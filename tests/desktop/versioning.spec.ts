import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Architecture Studio v1.2 on the real app: palette, typed links, undo, blast radius,
// snapshots, TO-BE branches, risk diff, controlled promotion, SVG/PNG export, Command Studio link.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `versioning-${Date.now()}`);
const out = path.resolve(".test-artifacts", `versioning-out-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
/** The error a command returns, as text (save errors are lists). */
async function failure(command: string, args: Record<string, unknown>): Promise<string> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__
    .invoke(command, args).then(() => "nessun errore", (e) => JSON.stringify(e)), { command, args });
}
type Doc = { id: string; revision: string; body: string; meta: Record<string, unknown> & { relationships: { encrypted?: boolean }[] } };
const resave = async (id: string, patch: Record<string, unknown>) => {
  const d = await invoke<Doc>("doc_get", { id });
  return invoke("doc_save", { request: { original_id: id, base_revision: d.revision, meta: { ...d.meta, ...patch }, body: d.body, bump: null, note: null, today } });
};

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
  await invoke("workspace_create", { path: root, name: "Versioning v1.2", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("builds a view from the palette with typed properties, typed links and undo", async () => {
  await page.getByRole("button", { name: "Nuova architettura", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  await editor.getByLabel("Titolo architettura", { exact: true }).fill("Ordini v1.2");
  await editor.getByLabel("Ambiente", { exact: true }).selectOption("prod");
  const palette = editor.getByRole("region", { name: "Palette componenti" });
  await palette.getByLabel("Cerca nella palette").fill("postgres");
  await palette.getByRole("button", { name: "+ PostgreSQL primary" }).click();
  await editor.getByLabel("WAL archiving", { exact: true }).selectOption("true");
  await palette.getByLabel("Cerca nella palette").fill("node.js api");
  await palette.getByRole("button", { name: "+ Node.js API" }).click();
  await expect(editor.getByLabel("Elemento selezionato", { exact: true })).toHaveValue("nodejs-api-1");
  await editor.getByRole("button", { name: "Aggiungi relazione", exact: true }).click();
  await editor.getByLabel("Etichetta relazione", { exact: true }).fill("Legge e scrive ordini");
  await editor.getByLabel("Tipo di relazione", { exact: true }).selectOption("database");
  await editor.getByLabel("Porta relazione", { exact: true }).fill("5432");
  await editor.getByLabel("Cifratura", { exact: true }).selectOption("false");

  // Undo / redo act on the model, one step per field.
  await editor.getByRole("button", { name: "Annulla modifica", exact: true }).click();
  await expect(editor.getByLabel("Cifratura", { exact: true })).toHaveValue("");
  await editor.getByRole("button", { name: "Ripeti modifica", exact: true }).click();
  await expect(editor.getByLabel("Cifratura", { exact: true })).toHaveValue("false");
  await expect(editor.locator(".react-flow__minimap")).toBeVisible();

  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordini v1.2" })).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(2);
  const file = await readFile(path.join(root, "architecture/arch-1.md"), "utf8");
  expect(file).toContain("component: postgresql-primary");
  expect(file).toContain("wal_archiving: true");
  expect(file).toContain("kind: database");
  expect(file).toContain("encrypted: false");
});

test("shows the blast radius and reports the unencrypted link", async () => {
  await page.getByLabel("Dettaglio elemento").selectOption("postgresql-primary-1");
  await page.getByRole("button", { name: "Blast radius", exact: true }).click();
  await expect(page.getByRole("region", { name: "Blast radius" }).or(page.getByLabel("Blast radius"))).toContainText("Node.js API · diretto");
  await expect(page.locator(".react-flow__node").filter({ hasText: "Impattato · livello 1" })).toHaveCount(1);
  await page.getByRole("tab", { name: "Review contestuale" }).click();
  await expect(page.getByText("Collegamento non cifrato: Legge e scrive ordini")).toBeVisible();
  await expect(page.getByText("Restore senza evidenza", { exact: true })).toBeVisible();
});

test("freezes a snapshot that cannot be edited", async () => {
  await page.getByRole("tab", { name: "Diagramma" }).click();
  await page.getByRole("button", { name: "Congela snapshot", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("arch-1-snap-1");
  const list = page.getByRole("complementary", { name: "Architetture" });
  await list.getByRole("button", { name: /snapshot/ }).click();
  await expect(page.getByText(/^Snapshot immutabile · /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica diagramma" })).toHaveCount(0);
  const snap = await invoke<Doc>("doc_get", { id: "arch-1-snap-1" });
  expect(await failure("doc_save", { request: { original_id: snap.id, base_revision: snap.revision, meta: { ...snap.meta, environment: "dev" }, body: snap.body, bump: null, note: null, today } })).toMatch(/immutabile/);
});

test("branches a TO-BE, compares risks and promotes it only when implemented, verified and approved", async () => {
  const list = page.getByRole("complementary", { name: "Architetture" });
  await list.getByRole("button", { name: /^Ordini v1\.2\s*AS-IS/ }).click();
  await page.getByRole("button", { name: "Crea alternativa TO-BE", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  await editor.getByLabel("Relazione selezionata", { exact: true }).selectOption("rel-1");
  await editor.getByLabel("Cifratura", { exact: true }).selectOption("true");
  await editor.getByRole("button", { name: "Salva architettura", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordini v1.2 — TO-BE" })).toBeVisible();

  await page.getByRole("tab", { name: "Confronto con la baseline" }).click();
  await expect(page.getByRole("region", { name: "Rischi mitigati" })).toContainText("Collegamento non cifrato");
  await expect(page.getByRole("region", { name: "Rischi introdotti" })).toContainText("Nessuno");
  await expect(page.getByLabel("Diagramma delle differenze").locator(".react-flow__edge")).toHaveCount(1);
  await page.screenshot({ path: ".test-artifacts/architecture-v1.2-compare.png" });

  await page.getByRole("button", { name: "Promuovi a AS-IS…" }).click();
  await page.getByRole("alertdialog", { name: "Conferma promozione" }).getByRole("button", { name: "Conferma promozione" }).click();
  await expect(page.getByRole("alert")).toContainText("promozione non consentita");
  await expect(page.getByRole("alert")).toContainText("ADR accettato");

  await resave("arch-1-to-be-1", { implemented_on: today, verified_on: today });
  await invoke("doc_save", { request: { original_id: null, base_revision: null, body: "", bump: null, note: null, today,
    meta: { id: "ADR-001", kind: "adr", title: "TLS verso il database", status: "accepted", date: today, decision: "Connessioni al database solo in TLS", architectures: ["arch-1-to-be-1"] } } });
  await page.reload();
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await page.getByRole("complementary", { name: "Architetture" }).getByRole("button", { name: /Ordini v1\.2 — TO-BE/ }).click();
  await page.getByRole("button", { name: "Promuovi a AS-IS…" }).click();
  await page.getByRole("alertdialog", { name: "Conferma promozione" }).getByRole("button", { name: "Conferma promozione" }).click();
  await expect(page.getByRole("status")).toContainText("arch-1 è la nuova AS-IS");
  await expect(page.getByRole("status")).toContainText("arch-1-snap-2");

  const live = await invoke<Doc>("doc_get", { id: "arch-1" });
  expect(live.meta.relationships[0].encrypted).toBe(true);
  expect(live.meta.promoted_from).toBe("arch-1-to-be-1");
  const old = await invoke<Doc>("doc_get", { id: "arch-1-snap-2" });
  expect(old.meta.relationships[0].encrypted).toBe(false);
  expect((await invoke<Doc>("doc_get", { id: "arch-1-to-be-1" })).meta.branch_status).toBe("promoted");
  await expect(page.getByRole("button", { name: "Modifica diagramma" })).toHaveCount(0);
});

test("exports the saved view as SVG and PNG", async () => {
  const svg = path.join(out, "ordini.svg");
  const png = path.join(out, "ordini.png");
  await invoke("architecture_export", { id: "arch-1", path: svg, format: "svg" });
  await invoke("architecture_export", { id: "arch-1", path: png, format: "png" });
  const text = await readFile(svg, "utf8");
  expect(text.startsWith("<svg")).toBe(true);
  expect(text).toContain("PostgreSQL primary");
  expect(text).toContain("Legge e scrive ordini [:5432] · TLS");
  const bytes = await readFile(png);
  expect(bytes.subarray(0, 8).toString("latin1")).toBe("\x89PNG\r\n\x1a\n");
  expect(bytes.length).toBeGreaterThan(5_000);
  await expect(invoke("architecture_export", { id: "arch-1", path: path.join(out, "x.txt"), format: "svg" })).rejects.toThrow(/estensione/);
});

test("opens Command Studio from a diagram element with its technologies", async () => {
  await page.getByRole("complementary", { name: "Architetture" }).getByRole("button", { name: /^Ordini v1\.2\s*AS-IS/ }).click();
  await page.getByLabel("Dettaglio elemento").selectOption("postgresql-primary-1");
  await page.getByRole("button", { name: "Comandi operativi →" }).click();
  await expect(page.getByRole("heading", { name: "Command Studio", level: 1 })).toBeVisible();
  await expect(page.getByRole("group", { name: "Tecnologie" }).getByRole("button", { name: "postgresql" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Tecnologie" }).getByRole("button", { name: "kubernetes" })).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

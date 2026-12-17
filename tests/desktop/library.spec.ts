import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

// Runbook Studio v1.3 on the real app: universal library, decision trees, adoption,
// runbook types and approval states, Markdown/HTML/PDF export of library runbooks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `library-${Date.now()}`);
const out = path.resolve(".test-artifacts", `library-out-${Date.now()}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}
async function failure(command: string, args: Record<string, unknown>): Promise<string> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__
    .invoke(command, args).then(() => "nessun errore", (e) => JSON.stringify(e)), { command, args });
}
type Doc = { id: string; revision: string; body: string; meta: Record<string, unknown> };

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
  // Empty workspace: the library must be there anyway.
  await invoke("workspace_create", { path: root, name: "Libreria v1.3", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("browses the bundled library offline and walks a decision tree with notes", async () => {
  await page.getByRole("button", { name: /^Libreria universale \(\d+\)$/ }).click();
  const list = page.getByRole("complementary");
  await expect(list.getByText(/^\d{2,} di \d{2,} procedure$/)).toBeVisible();
  await list.getByLabel("Dominio", { exact: true }).selectOption("kubernetes");
  await list.getByRole("button", { name: /UNI-K8S-001/ }).click();
  await expect(page.getByRole("heading", { name: "HTTP 503 da un servizio su Kubernetes", level: 1 })).toBeVisible();
  await expect(page.getByText("Runbook universale", { exact: true })).toBeVisible();
  await expect(page.getByText("In revisione", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica", exact: true })).toHaveCount(0);
  for (const heading of ["Scopo", "Checklist preliminare", "Procedura", "Rollback", "Escalation"]) {
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }

  const tree = page.getByRole("region", { name: "Albero decisionale" });
  await expect(tree.getByText(/^1\. L'Ingress/)).toBeVisible();
  await tree.getByRole("button", { name: "Sì", exact: true }).click();
  await expect(tree.getByText("Comando suggerito:")).toBeVisible();
  await tree.getByRole("button", { name: "Sì", exact: true }).click();
  await tree.getByLabel("Nota sul risultato osservato").fill("0 endpoint su 3 Pod");
  await tree.getByRole("button", { name: "Endpoint presenti ma non pronti" }).click();
  await tree.getByRole("button", { name: "← Indietro" }).click();
  await expect(tree.getByLabel("Nota sul risultato osservato")).toHaveValue("0 endpoint su 3 Pod");
  await tree.getByRole("button", { name: "Endpoint presenti ma non pronti" }).click();
  await tree.getByRole("button", { name: "Sì", exact: true }).click();
  await expect(tree.getByRole("status")).toContainText("Readiness fallita");
  await expect(tree.getByRole("list", { name: "Percorso" }).getByText("Nota: 0 endpoint su 3 Pod")).toBeVisible();
  await page.screenshot({ path: path.resolve(".test-artifacts", "runbook-v1.3-tree.png") });
});

test("opens Command Studio from a tree step", async () => {
  const tree = page.getByRole("region", { name: "Albero decisionale" });
  await tree.getByRole("button", { name: "Ricomincia" }).click();
  await tree.getByRole("button", { name: "Sì", exact: true }).click();
  await tree.getByRole("button", { name: "Apri in Command Studio →" }).click();
  await expect(page.getByRole("group", { name: "Tecnologie" }).getByRole("button", { name: "kubernetes" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
});

test("copies a library runbook into the workspace as an editable project draft", async () => {
  await page.getByRole("button", { name: /^Libreria universale/ }).click();
  await page.getByRole("complementary").getByRole("button", { name: /UNI-PG-001/ }).click();
  await page.getByRole("button", { name: "Copia nel workspace" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copiato nel workspace come RUN-PG-001" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Workspace (1)" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Runbook di progetto", { exact: true })).toBeVisible();
  await expect(page.getByText("UNI-PG-001@0.1.0")).toBeVisible();
  await expect(page.getByRole("button", { name: "Modifica", exact: true })).toBeVisible();
  const file = await readFile(path.join(root, "runbook", "RUN-PG-001.md"), "utf8");
  expect(file).toContain("runbook_type: project");
  expect(file).toContain("approval: draft");
  expect(file).toContain("## Verifiche finali e criteri di successo");

  // The library copy is untouched and says it was adopted.
  await page.getByRole("button", { name: /^Libreria universale/ }).click();
  await page.getByRole("complementary").getByRole("button", { name: /UNI-PG-001/ }).click();
  await expect(page.getByText(/Già copiato come RUN-PG-001/)).toBeVisible();
  expect((await invoke<Doc>("doc_get", { id: "UNI-PG-001" })).meta.runbook_type).toBe("universal");
});

test("enforces approval states and filters by type and approval", async () => {
  const d = await invoke<Doc>("doc_get", { id: "RUN-PG-001" });
  const save = (patch: Record<string, unknown>) => ({ request: { original_id: d.id, base_revision: d.revision, meta: { ...d.meta, ...patch }, body: d.body, bump: null, note: null, today } });
  expect(await failure("doc_save", save({ approval: "approved" }))).toContain("reviewer");
  expect(await failure("doc_save", save({ approval: "validated", reviewer: "SRE" }))).toContain("last_tested");
  expect(await failure("doc_save", save({ runbook_type: "component" }))).toContain("asset");
  await invoke("doc_save", save({ approval: "approved", reviewer: "Team DBA", owner: "Team piattaforma" }));
  await page.reload();
  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
  const list = page.getByRole("complementary");
  await list.getByLabel("Approvazione", { exact: true }).selectOption("approved");
  await expect(list.getByRole("button", { name: /RUN-PG-001/ })).toBeVisible();
  await list.getByLabel("Tipologia", { exact: true }).selectOption("incident");
  await expect(list.getByText("0 di 1 procedure")).toBeVisible();
});

test("exports library runbooks to self-contained HTML, Markdown and PDF", async () => {
  const ids = ["UNI-K8S-001", "UNI-PG-001", "RUN-PG-001"];
  const html = path.join(out, "manuale.html");
  const md = path.join(out, "manuale.md");
  const pdf = path.join(out, "manuale.pdf");
  const request = (format: string, p: string) => ({ request: { ids, format, title: "Manuale <operativo>", selection: "Selezione", today, path: p } });
  await invoke("runbook_export", request("html", html));
  await invoke("runbook_export", request("markdown", md));
  await invoke("runbook_export", request("a5", pdf));
  expect(await failure("runbook_export", request("html", path.join(out, "x.pdf")))).toContain(".html");

  const h = await readFile(html, "utf8");
  expect(h).toContain("default-src 'none'");
  expect(h).not.toMatch(/<script|src="http|<link /);
  expect(h).toContain("Manuale &lt;operativo&gt;");
  expect(h.indexOf('id="uni-k8s-001"')).toBeLessThan(h.indexOf('id="run-pg-001"'));
  expect(h).toContain("Albero decisionale: HTTP 503");
  const m = await readFile(md, "utf8");
  expect(m).toContain("## UNI-PG-001 · Backup logico PostgreSQL");
  expect(m).toContain("### Procedura");
  expect(m).toContain("**1. L'Ingress");
  expect((await readFile(pdf)).subarray(0, 5).toString()).toBe("%PDF-");

  expect(h.match(/<li><a href="#/g)).toHaveLength(3);
  expect(errors).toEqual([]);
});

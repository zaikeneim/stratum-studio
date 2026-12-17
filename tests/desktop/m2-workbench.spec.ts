import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M2 — Configuration Workbench (E2E-007, E2E-008, E2E-009, E2E-010) on the real desktop app:
// real WebView2, real Monaco Editor & DiffEditor, real Rust IPC, real 3-way merge, real layouts & external Git repo.
let browser: Browser;
let page: Page;
const stamp = Date.now();
const root = path.resolve(".test-artifacts", `m2-workbench-${stamp}`);
const externalRepo = path.resolve(".test-artifacts", `m2-ext-repo-${stamp}`);
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(
    ({ command, args }) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } })
        .__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
}

const studio = () => page.getByRole("dialog", { name: "Configuration Studio" });
const filesList = () => studio().getByRole("list", { name: "File generati" });

const view = {
  id: "arch-m2",
  kind: "architecture",
  title: "Ordini M2",
  scenario: "as-is",
  level: "container",
  environment: "staging",
  criticality: "high",
  nodes: [
    {
      id: "api",
      name: "Orders API",
      element_type: "container",
      component: "nodejs-api",
      technology: "Node.js",
      properties: { port: 8080, health_endpoint: "/healthz" },
      facts: { replicas: 3, exposure: "public" },
      position: { x: 0, y: 0 },
    },
    {
      id: "db",
      name: "Orders DB",
      element_type: "container",
      component: "postgresql",
      technology: "PostgreSQL",
      properties: { version: "17" },
      position: { x: 300, y: 0 },
    },
  ],
  relationships: [{ id: "r1", source: "api", target: "db", label: "SQL", kind: "database" }],
};

async function appendInMonaco(text: string) {
  await studio().getByTestId("code-editor").locator(".view-lines").first().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(text);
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
  await mkdir(root, { recursive: true });
  await mkdir(externalRepo, { recursive: true });
  // Initialize a real local Git repository for external output & read-only Git verification.
  execFileSync("git", ["init", "-q"], { cwd: externalRepo });
  await invoke("workspace_create", { path: root, name: "M2 Workbench", kind: "company", starter: false });
  await invoke("doc_save", { request: { original_id: null, base_revision: null, meta: view, body: "## Contesto\n", bump: null, note: null, today } });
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

test("E2E-007 & E2E-008: edits Helm chart in Monaco before saving, validates edited content across L1-L5 and enforces hash-verified write", async () => {
  await page.getByRole("button", { name: "Genera configurazioni" }).click();
  await expect(studio()).toBeVisible();
  await studio().getByRole("tab", { name: "Helm chart" }).click();
  await filesList().getByRole("button", { name: /values\.yaml/ }).click();
  await expect(studio().getByTestId("code-editor")).toBeVisible();

  // Edit live in Monaco: inject a secret -> Level-5 validation blocks saving immediately.
  await appendInMonaco("\napiSecret: AKIA1234567890ABCDEF\n");
  await expect(studio()).toContainText(/Critico [1-9]/, { timeout: 10_000 });
  await expect(studio()).toContainText("Scrittura bloccata");
  await expect(studio().getByRole("button", { name: /^Scrivi \d+ file nel workspace$/ })).toBeDisabled();

  // Reset to generated -> add a safe operational comment -> add a custom file -> save exact validated draft.
  await studio().getByRole("button", { name: "Ripristina generato" }).click();
  await expect(studio()).toContainText("Critico 0", { timeout: 10_000 });
  await appendInMonaco("\n# tuned-in-monaco-preview\n");
  await expect(filesList().getByText("Modificato in anteprima")).toBeVisible();

  // Add an extra file to the generation set.
  await studio().getByRole("button", { name: "+ File" }).click();
  await studio().getByLabel("Nome nuovo file").fill("arch-m2/NOTES-custom.txt");
  await studio().getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(filesList()).toContainText("NOTES-custom.txt");

  // Multilevel Validation tab (L1-L5) + Level 4 tool check.
  await studio().getByRole("tab", { name: "Validazione (L1–L5)" }).click();
  await expect(studio()).toContainText("L1");
  await expect(studio()).toContainText("L5");
  await expect(studio()).toContainText("Non eseguito");
  await studio().getByRole("button", { name: "Esegui tool ufficiali (Livello 4)" }).click();
  await expect(studio()).toContainText(/helm lint|helm non installato/, { timeout: 30_000 });

  // Hash verification guard via backend IPC refuses tampered hash.
  const staleErr = await page.evaluate(async () => {
    try {
      await (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } })
        .__TAURI_INTERNALS__.invoke("workbench_write", {
          target: "helm",
          dir: "infrastructure/generated/arch-m2/helm",
          files: [{ path: "infrastructure/generated/arch-m2/helm/README.md", text: "x" }],
          validatedHash: "stale-invalid-hash",
          overwrite: [],
          externalDir: null,
        });
      return "";
    } catch (e) {
      return String(e);
    }
  });
  expect(staleErr).toContain("modificato dopo la validazione");

  // Write the edited & validated draft to workspace and prove exact edited bytes landed on disk.
  await studio().getByRole("tab", { name: "Editor Monaco" }).click();
  await studio().getByRole("button", { name: /^Scrivi \d+ file nel workspace$/ }).click();
  await expect(studio().getByRole("status").first()).toContainText("file scritti");
  const diskValues = await readFile(path.join(root, "infrastructure/generated/arch-m2/helm/arch-m2/values.yaml"), "utf8");
  expect(diskValues).toContain("# tuned-in-monaco-preview");
  const diskExtra = await readFile(path.join(root, "infrastructure/generated/arch-m2/helm/arch-m2/NOTES-custom.txt"), "utf8");
  expect(diskExtra).toContain("File personalizzato");
  expect(errors).toEqual([]);
});

test("E2E-009: three-way merge combines disjoint local and architecture edits cleanly in Diff & Merge view", async () => {
  // Switch to Compose, write baseline (records BASE snapshot in .stratum/generated-base/).
  await studio().getByRole("tab", { name: "Docker Compose" }).click();
  await studio().getByRole("button", { name: "Scrivi 2 file nel workspace" }).click();
  await expect(studio().getByRole("status").first()).toContainText("2 file scritti");

  // 1) Local manual edit on top of compose.yaml (add comment at line 3).
  const composeRel = "infrastructure/generated/arch-m2/compose/compose.yaml";
  const composeDisk = path.join(root, composeRel);
  const localContent = (await readFile(composeDisk, "utf8")).replace("name: arch-m2", "# local-ops-note\nname: arch-m2");
  await writeFile(composeDisk, localContent, "utf8");

  // 2) Architecture model update on a different line (change API port 8080 -> 9090).
  const doc = await invoke<{ meta: typeof view; revision: string; body: string }>("doc_get", { id: "arch-m2" });
  await invoke("doc_save", {
    request: {
      original_id: "arch-m2",
      base_revision: doc.revision,
      meta: {
        ...doc.meta,
        nodes: doc.meta.nodes.map((n) => (n.id === "api" ? { ...n, properties: { ...n.properties, port: 9090 } } : n)),
      },
      body: doc.body,
      bump: null,
      note: null,
      today,
    },
  });

  // Reopen Configuration Studio -> 3-way clean merge is detected!
  await studio().getByRole("button", { name: "Chiudi" }).click();
  await page.getByRole("button", { name: "Genera configurazioni" }).click();
  await studio().getByRole("tab", { name: "Docker Compose" }).click();
  await filesList().getByRole("button", { name: /^compose\.yaml/ }).click();
  await expect(studio()).toContainText("Unione 3-vie pulita");

  // Open side-by-side Monaco Diff & Merge view and apply clean 3-way merge.
  await studio().getByRole("tab", { name: "Diff & Merge 3-vie" }).click();
  await expect(studio().getByTestId("diff-editor")).toBeVisible();
  await studio().getByRole("button", { name: "Applica merge 3-vie" }).click();
  await studio().getByRole("button", { name: /^Scrivi \d+ file nel workspace$/ }).click();
  await expect(studio().getByRole("status").first()).toContainText("file scritti");

  // Verify BOTH local manual edit and architecture change survived together!
  const merged = await readFile(composeDisk, "utf8");
  expect(merged).toContain("# local-ops-note");
  expect(merged).toContain("9090");
  expect(errors).toEqual([]);
});

test("E2E-010: custom Layout Designer writes to authorized external Git repo and inspects divergences and Git read-only", async () => {
  await studio().getByRole("tab", { name: "Layout Designer" }).click();
  const pattern = studio().getByLabel("Pattern directory personalizzato");
  await pattern.fill("deploy/${environment}/${architecture}");
  await studio().getByLabel("ID layout personalizzato").fill("team-compose");
  await studio().getByLabel("Nome layout personalizzato").fill("Team Compose");
  await studio().getByRole("button", { name: "Salva come template" }).click();
  await expect(studio().getByRole("status").first()).toContainText("Layout salvato");

  // Set authorized external repository directory and write files there.
  await studio().getByRole("textbox", { name: "Cartella di output esterna" }).fill(externalRepo);
  await expect(studio().getByRole("button", { name: /Scrivi \d+ file nella cartella esterna/ })).toBeEnabled({ timeout: 10_000 });
  await studio().getByRole("button", { name: /Scrivi \d+ file nella cartella esterna/ }).click();
  await expect(studio().getByRole("status").filter({ hasText: /file scritti in deploy\/staging\/arch-m2/ })).toBeVisible();

  const extCompose = path.join(externalRepo, "deploy/staging/arch-m2/compose.yaml");
  expect(await readFile(extCompose, "utf8")).toContain("9090");

  // Inspect Source of Truth Divergences & Read-Only Git status in that external repository.
  await studio().getByRole("tab", { name: "Divergenze & Git" }).click();
  const gitSection = studio().getByRole("region", { name: "Stato Git sola lettura" });
  await expect(gitSection).toContainText("deploy/");
  await expect(gitSection).toContainText("Messaggio di commit suggerito");
  const divSection = studio().getByRole("region", { name: "Source of truth e divergenze" });
  await expect(divSection).toContainText("Allineato");
  await expect(divSection.getByRole("button", { name: /Importa modifiche supportate/ })).toBeVisible();

  await studio().getByRole("button", { name: "Chiudi" }).click();
  expect(errors).toEqual([]);
});

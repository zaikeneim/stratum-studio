import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, readdir } from "node:fs/promises";
import path from "node:path";

// Real Tauri app, real kind cluster (stratum-lab), real kubectl: no mocks.
// Without a running Docker daemon only the UI and gate tests run; the end-to-end lab runs are skipped and reported as such.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `lab-${Date.now()}`);
const errors: string[] = [];
let dockerReady = false;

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
  await mkdir(root, { recursive: true });
  await invoke("workspace_create", { path: root, name: "Lab v0.7 smoke", kind: "personal", starter: true });
  await page.reload();
  await page.getByRole("button", { name: "Engineering Lab", exact: true }).click();
  const doctor = await invoke<{ problems: string[] }>("lab_doctor");
  dockerReady = doctor.problems.length === 0;
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

const stage = (title: string) => page.getByRole("region", { name: `Fase ${title}` });

test("lists the bundled labs, reports tool status and keeps the gate closed", async () => {
  const list = page.getByRole("complementary", { name: "Laboratori" });
  await expect(list.getByRole("button")).toHaveCount(2);
  await expect(list).toContainText("HTTP 503 dopo un rilascio");
  await expect(list).toContainText("OOMKilled dopo un cambio di configurazione");
  await expect(page.getByLabel("Stato strumenti")).toContainText("kubectl");
  if (!dockerReady) await expect(page.getByRole("alert").filter({ hasText: "Laboratorio non disponibile" })).toBeVisible();
  // Only bundled labs and indexed diagnosis commands exist: nothing to pass a free command through.
  await expect(invoke("lab_stage", { id: "../../etc", stage: "setup" })).rejects.toThrow(/sconosciuto/);
  await expect(invoke("lab_diagnose", { id: "http-503", index: 99 })).rejects.toThrow(/sconosciuto/);
  const hint = await invoke<string>("lab_shell_hint", { id: "http-503" });
  expect(hint).toContain("--context kind-stratum-lab -n lab-http-503");
  // The starter workspace has the procedures the labs exercise.
  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
  await expect(page.getByText("Diagnosi di un container OOMKilled")).toBeVisible();
  await page.getByRole("button", { name: "Engineering Lab", exact: true }).click();
});

test("reproduces, diagnoses and fixes the HTTP 503 lab step by step", async () => {
  test.skip(!dockerReady, "Docker non disponibile: lab end-to-end non eseguito");
  test.setTimeout(20 * 60_000);
  await page.getByRole("complementary", { name: "Laboratori" }).getByText("HTTP 503 dopo un rilascio").click();

  await stage("Ambiente sano").getByRole("button", { name: "Avvia" }).click();
  await expect(stage("Ambiente sano")).toContainText("· superata", { timeout: 15 * 60_000 });
  await expect(page.getByTestId("result-setup")).toContainText("✔ Il gateway risponde 200");

  await stage("Rilascio del refactoring delle label").getByRole("button", { name: "Provoca l'incidente" }).click();
  await expect(stage("Rilascio del refactoring delle label")).toContainText("· superata", { timeout: 3 * 60_000 });
  await expect(page.getByTestId("result-incident")).toContainText("✔ Il gateway risponde 503");

  await page.getByRole("button", { name: "3. Service web: selector e porte" }).click();
  await expect(page.getByLabel("Output diagnosi")).toContainText("app.kubernetes.io/name: web", { timeout: 60_000 });
  await page.getByRole("button", { name: "4. EndpointSlice del Service web" }).click();
  await expect(page.getByLabel("Output diagnosi")).toContainText("kubernetes.io/service-name: web", { timeout: 60_000 });

  // Not fixed yet: verification must fail, not pass by accident.
  const solution = stage("Correzione");
  await solution.getByRole("button", { name: "Verifica la mia correzione" }).click();
  await expect(solution).toContainText("non superata", { timeout: 4 * 60_000 });
  await solution.getByRole("button", { name: "Applica soluzione di riferimento" }).click();
  await expect(solution).toContainText("· superata", { timeout: 4 * 60_000 });
  await expect(page.getByTestId("result-solution")).toContainText("✔ Il Service web ha endpoint pronti");
  await page.screenshot({ path: ".test-artifacts/lab-503.png" });
});

test("runs the OOMKilled lab as an automated test and points to the procedure", async () => {
  test.skip(!dockerReady, "Docker non disponibile: lab end-to-end non eseguito");
  test.setTimeout(20 * 60_000);
  await page.getByRole("complementary", { name: "Laboratori" }).getByText("OOMKilled dopo un cambio di configurazione").click();
  await page.getByRole("button", { name: "Esegui tutte le fasi" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Laboratorio" })).toContainText("Laboratorio superato", { timeout: 15 * 60_000 });
  await expect(page.getByTestId("result-incident")).toContainText("✔ Un container report è stato terminato per OOMKilled");
  await expect(page.getByTestId("result-solution")).toContainText("✔ Il servizio elabora ancora batch da 160 MB");
  // The run ends fixed: diagnosis shows the new limit (logs of the killed container are covered while the incident is live).
  await page.getByRole("button", { name: "3. Dettaglio del Pod e limiti" }).click();
  await expect(page.getByLabel("Output diagnosi")).toContainText("memory:  256Mi", { timeout: 60_000 });
  await page.getByRole("button", { name: "RUN-K8S-024" }).click();
  await expect(page.getByRole("heading", { name: "Diagnosi di un container OOMKilled" })).toBeVisible();

  // Every command is in the workspace audit log, without the private kubeconfig path.
  const files = await readdir(path.join(root, "audit"));
  const audit = (await Promise.all(files.map((f) => readFile(path.join(root, "audit", f), "utf8")))).join("");
  expect(audit).toContain('"lab":"oom-killed"');
  expect(audit).toContain("--kubeconfig <lab-kubeconfig> --context kind-stratum-lab --namespace lab-oom-killed");
  expect(audit).not.toMatch(/AppData/i);
  expect(errors).toEqual([]);
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M4 (WP-4.1) on the real app: lesson sheet (L1–L4, Diátaxis, prerequisites, versions), track filters and
// the self-assessment quiz with commented solutions, read from the bundled Technology Packs. Real IPC, no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m4-lesson-${Date.now()}`);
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

test("a lesson shows its sheet and quiz, prerequisites open the lesson they name, and the track filters by level and type", async () => {
  await invoke("workspace_create", { path: root, name: "M4 lezioni", kind: "company", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Kubernetes Engineering/ }).click();

  // Track page: filters by competence level and Diátaxis type.
  const svc = page.getByRole("button", { name: /Service, EndpointSlice, CoreDNS e readiness/ });
  const oom = page.getByRole("button", { name: /Requests, limits, QoS e OOMKilled/ });
  const cp = page.getByRole("button", { name: /Control plane: kube-apiserver/ });
  await expect(svc).toBeVisible();
  await expect(cp).toBeVisible();
  const filters = page.getByRole("group", { name: "Filtra le lezioni" });
  await filters.getByLabel("Tipo di contenuto").selectOption("explanation");
  await expect(cp).toBeVisible();
  await expect(svc).toHaveCount(0);
  await filters.getByLabel("Tipo di contenuto").selectOption("troubleshooting");
  await filters.getByLabel("Livello").selectOption("L3");
  await expect(svc).toBeVisible();
  await expect(oom).toBeVisible();
  await expect(cp).toHaveCount(0);
  await filters.getByLabel("Livello").selectOption("L1");
  await expect(page.getByText("Nessuna lezione del percorso corrisponde ai filtri.")).toBeVisible();
  await filters.getByLabel("Livello").selectOption("");
  await filters.getByLabel("Tipo di contenuto").selectOption("");

  await svc.click();
  const sheet = page.getByRole("region", { name: "Scheda della lezione" });
  await expect(sheet.getByText("L3 · Production Engineer")).toBeVisible();
  await expect(sheet.getByText("Troubleshooting", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/Kubernetes 1\.21\+/)).toBeVisible();
  await expect(sheet.getByText("Ultima revisione")).toBeVisible();
  await expect(sheet.getByRole("listitem").filter({ hasText: /Distinguere dagli endpoint/ })).toBeVisible();

  // Quiz: the solution stays hidden until an answer is checked; a wrong answer shows the right one and why.
  const quiz = page.getByRole("region", { name: "Quiz di autovalutazione" });
  const first = quiz.getByRole("group", { name: /EndpointSlice non elenca alcun endpoint/ });
  await expect(quiz.getByRole("status")).toHaveCount(0);
  await first.getByLabel("La readiness probe fallisce su tutti i Pod").check();
  await quiz.getByRole("button", { name: "Verifica risposta" }).first().click();
  await expect(quiz.getByRole("status").first()).toContainText("Non corretto. Risposta giusta: Il selector del Service non corrisponde alle label dei Pod.");
  await expect(quiz.getByRole("status").first()).toContainText("ready false");
  await first.getByLabel("Il selector del Service non corrisponde alle label dei Pod").check();
  await expect(quiz.getByRole("status")).toHaveCount(0);
  await quiz.getByRole("button", { name: "Verifica risposta" }).first().click();
  await expect(quiz.getByRole("status").first()).toContainText("Corretto.");
  await expect(quiz.getByText("Risposte corrette: 1 su 1 verificate · 3 domande")).toBeVisible();

  // Prerequisites: a Keycloak lesson names the previous one with its status, and opens it. The Keycloak pack is
  // optional, so it is activated first, as a user would from the Technology Catalog.
  await invoke("packs_set_active", { id: "keycloak", active: true, withDependencies: true });
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Keycloak & Identity Engineering/ }).click();
  await page.getByRole("button", { name: /Token validation, PKCE/ }).click();
  const kcSheet = page.getByRole("region", { name: "Scheda della lezione" });
  await expect(kcSheet.getByText(/Keycloak 26\.2\+/)).toBeVisible();
  const prereq = kcSheet.getByRole("button", { name: /Architettura Keycloak, Realm, Client/ });
  await expect(kcSheet.getByText("Non iniziata")).toBeVisible();
  await prereq.click();
  await expect(page.getByRole("heading", { level: 1, name: /Architettura Keycloak, Realm, Client/ })).toBeVisible();
  // A lesson without a quiz shows no quiz section.
  await expect(page.getByRole("region", { name: "Quiz di autovalutazione" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the Docker track lists its five lessons, opens one with its sheet and quiz", async () => {
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Docker Engineering/ }).click();
  for (const title of [/Immagini, layer e build/, /Immagini sicure/, /Runtime dei container/, /Docker Compose per lo sviluppo/, /Troubleshooting dei container/]) {
    await expect(page.getByRole("button", { name: title })).toBeVisible();
  }
  await page.getByRole("button", { name: /Immagini sicure/ }).click();
  const sheet = page.getByRole("region", { name: "Scheda della lezione" });
  await expect(sheet.getByText("Production readiness", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/Docker Engine 23\+/)).toBeVisible();
  // The prerequisite is the first lesson of the track and opens it.
  await sheet.getByRole("button", { name: /Immagini, layer e build/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Immagini, layer e build/ })).toBeVisible();
  const quiz = page.getByRole("region", { name: "Quiz di autovalutazione" });
  const layered = quiz.getByRole("group", { name: /cancellato con RUN rm/ });
  await layered.getByLabel(/resta nel layer in cui è stato creato/).check();
  await quiz.getByRole("button", { name: "Verifica risposta" }).nth(2).click();
  await expect(quiz.getByRole("status").first()).toContainText("Corretto.");
  await expect(quiz.getByText("Risposte corrette: 1 su 1 verificate · 3 domande")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the MongoDB and Redis tracks list their lessons and a lesson shows its sheet and quiz", async () => {
  await page.reload();
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /MongoDB Engineering/ }).click();
  for (const title of [/Replica set, elezioni/, /Modellazione dei documenti e indici/, /Backup e restore di MongoDB/, /Troubleshooting MongoDB/]) {
    await expect(page.getByRole("button", { name: title })).toBeVisible();
  }
  await page.getByRole("button", { name: /Backup e restore di MongoDB/ }).click();
  const sheet = page.getByRole("region", { name: "Scheda della lezione" });
  await expect(sheet.getByText("Disaster recovery", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/MongoDB Database Tools 100\.x/)).toBeVisible();

  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await page.getByRole("button", { name: /Redis Engineering/ }).click();
  for (const title of [/Strutture dati, pattern di cache/, /Persistenza Redis/, /Alta disponibilità Redis/, /Troubleshooting Redis/]) {
    await expect(page.getByRole("button", { name: title })).toBeVisible();
  }
  await page.getByRole("button", { name: /Alta disponibilità Redis/ }).click();
  const quiz = page.getByRole("region", { name: "Quiz di autovalutazione" });
  const slots = quiz.getByRole("group", { name: /CROSSSLOT/ });
  await slots.getByLabel(/Usando una hash tag comune/).check();
  await quiz.getByRole("button", { name: "Verifica risposta" }).nth(1).click();
  await expect(quiz.getByRole("status").first()).toContainText("Corretto.");
  await expect(quiz.getByText("Risposte corrette: 1 su 1 verificate · 3 domande")).toBeVisible();
  expect(errors).toEqual([]);
});

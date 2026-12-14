import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Real Tauri/WebView2 IPC, real files, real Monaco: no mocks.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `infra-${Date.now()}`);
const errors: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

/** Types at the end of the open Monaco model. */
async function appendToEditor(text: string) {
  // Monaco may use EditContext instead of a textarea: click into the text like a user.
  await page.getByTestId("code-editor").locator(".view-lines").first().click();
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
  await invoke("workspace_create", { path: root, name: "Infrastructure v0.5 smoke", kind: "personal", starter: false });
  await page.reload();
  await page.getByRole("button", { name: "Infrastructure Studio", exact: true }).click();
});
test.afterAll(async () => { await browser?.close(); });
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

const analysis = () => page.getByRole("region", { name: "Risultati analisi" });

test("creates a Helm chart from a template, renders it locally and blocks a literal secret", async () => {
  await page.getByRole("button", { name: "Da template…" }).click();
  await page.getByRole("radio", { name: /Helm · chart di servizio/ }).check();
  await page.getByLabel("Nome", { exact: true }).fill("orders-api");
  await page.getByRole("button", { name: "Crea file", exact: true }).click();
  await expect(page.getByText("infrastructure/helm/orders-api/values.yaml", { exact: true })).toBeVisible();
  await expect(analysis().getByText("Critico: 0")).toBeVisible();
  await expect(analysis().getByText("Avviso: 0")).toBeVisible();

  await page.getByRole("tab", { name: /Render/ }).click();
  await page.getByLabel("Template renderizzato").selectOption({ label: "templates/deployment.yaml" });
  const lines = page.getByTestId("code-editor").locator(".view-lines");
  await expect(lines).toContainText("release-name-orders-api");
  // Monaco only draws the visible lines: check the full render through the same command.
  const full = await invoke<{ rendered: { template: string; text: string }[] }>("infra_analyze", { path: "infrastructure/helm/orders-api/values.yaml", overrides: {} });
  expect(full.rendered.find((r) => r.template.endsWith("deployment.yaml"))?.text).toContain('image: "ghcr.io/example/orders-api:1.0.0"');

  await page.getByRole("tab", { name: "Sorgente" }).click();
  await appendToEditor("\ndbPassword: hunter2-literal\n");
  await expect(analysis().getByText("Critico: 1")).toBeVisible();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert").getByText(/salvataggio bloccato/)).toBeVisible();
  expect(await readFile(path.join(root, "infrastructure/helm/orders-api/values.yaml"), "utf8")).not.toContain("hunter2");

  await page.getByRole("button", { name: "Ricarica dal disco" }).click();
  await page.getByRole("button", { name: "Conferma" }).click();
  await expect(analysis().getByText("Critico: 0")).toBeVisible();
  await page.screenshot({ path: ".test-artifacts/infrastructure-helm.png" });
});

test("lints a hand-written manifest, reports blocked state files and jumps to findings", async () => {
  await mkdir(path.join(root, "infrastructure/kubernetes"), { recursive: true });
  await writeFile(path.join(root, "infrastructure/kubernetes/web.yaml"), [
    "apiVersion: apps/v1",
    "kind: Deployment",
    "metadata:",
    "  name: web",
    "spec:",
    "  replicas: 2",
    "  selector:",
    "    matchLabels:",
    "      app: web",
    "  template:",
    "    metadata:",
    "      labels:",
    "        app: web",
    "    spec:",
    "      containers:",
    "        - name: web",
    "          image: nginx:latest",
    "---",
    "apiVersion: v1",
    "kind: Service",
    "metadata:",
    "  name: web",
    "spec:",
    "  selector:",
    "    app: website",
    "  ports:",
    "    - port: 80",
    "",
  ].join("\n"));
  await mkdir(path.join(root, "infrastructure/terraform/legacy"), { recursive: true });
  await writeFile(path.join(root, "infrastructure/terraform/legacy/terraform.tfstate"), "{}");
  await page.getByRole("button", { name: "Aggiorna" }).click();
  await expect(page.getByRole("alert").getByText("infrastructure/terraform/legacy/terraform.tfstate")).toBeVisible();

  await page.getByRole("complementary", { name: "File infrastruttura" }).getByRole("button", { name: "kubernetes/web.yaml" }).click();
  await expect(analysis().getByText(/nessun endpoint, risposta 503/)).toBeVisible();
  await expect(analysis().getByText(/immagine senza tag fisso/)).toBeVisible();
  await expect(analysis().getByText(/senza readinessProbe/)).toBeVisible();
  await analysis().getByText(/immagine senza tag fisso/).click();
  await expect(page.locator(".monaco-editor .current-line").first()).toBeVisible();
  await expect(page.locator(".monaco-editor .squiggly-warning").first()).toBeVisible();
});

test("shows the Terraform module graph and refuses to overwrite external changes", async () => {
  await page.getByRole("button", { name: "Da template…" }).click();
  await page.getByRole("radio", { name: /Terraform · cluster EKS/ }).check();
  await page.getByLabel("Nome", { exact: true }).fill("platform");
  await page.getByRole("button", { name: "Crea file", exact: true }).click();
  await expect(page.getByText("infrastructure/terraform/platform/main.tf", { exact: true })).toBeVisible();
  await expect(analysis().getByText("Critico: 0")).toBeVisible();
  await expect(analysis().getByText("Errore: 0")).toBeVisible();
  await expect(analysis().getByText("Avviso: 0")).toBeVisible();

  await page.getByRole("tab", { name: "Modulo e dipendenze" }).click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /module\.eks/ })).toBeVisible();
  expect(await page.locator(".react-flow__edge").count()).toBeGreaterThan(3);
  await page.screenshot({ path: ".test-artifacts/infrastructure-terraform.png" });

  await page.getByRole("tab", { name: "Sorgente" }).click();
  const main = path.join(root, "infrastructure/terraform/platform/main.tf");
  await writeFile(main, (await readFile(main, "utf8")) + "\n# changed elsewhere\n");
  await appendToEditor("\n# changed in Stratum\n");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByRole("alert").getByText(/modificato fuori da Stratum/)).toBeVisible();
  const disk = await readFile(main, "utf8");
  expect(disk).toContain("changed elsewhere");
  expect(disk).not.toContain("changed in Stratum");
  expect(errors).toEqual([]);
});

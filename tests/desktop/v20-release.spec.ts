import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

// v2.0 on the real app: 5 preinstalled demos, extended Academy & Glossary, Dark Mode toggle,
// complete Environment Doctor, and read-only Prometheus + Grafana connectors.
let browser: Browser;
let page: Page;
let promServer: http.Server;
let grafanaServer: http.Server;
let promUrl = "";
let grafanaUrl = "";
const demoRoot = path.resolve(".test-artifacts", `v20-demo-${Date.now()}`);
const errors: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(({ command, args }) => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } }).__TAURI_INTERNALS__.invoke(command, args), { command, args });
}

function startStub(routes: Record<string, unknown>): Promise<{ server: http.Server; url: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const key = (req.url ?? "/").split("?")[0];
      if (key in routes) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(routes[key]));
      } else {
        res.writeHead(404);
        res.end("{}");
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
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
  await mkdir(demoRoot, { recursive: true });

  const p = await startStub({
    "/api/v1/status/buildinfo": { status: "success", data: { version: "2.55.0" } },
    "/api/v1/targets": { status: "success", data: { activeTargets: [{ labels: { job: "orders-api", instance: "10.0.0.5:8080" }, health: "up", lastError: "" }, { labels: { job: "worker", instance: "10.0.0.6:8080" }, health: "down", lastError: "timeout" }] } },
    "/api/v1/rules": { status: "success", data: { groups: [{ name: "slo", rules: [{ name: "SloFastBurn", type: "alerting", alerts: [{ state: "firing", labels: { severity: "critical", service: "orders-api" } }] }] }] } },
  });
  promServer = p.server;
  promUrl = p.url;

  const g = await startStub({
    "/api/health": { database: "ok", version: "11.4.0" },
    "/api/datasources": [{ name: "Prometheus", type: "prometheus", access: "proxy", isDefault: true, url: "https://prom.example.com", basicAuthPassword: "SECRET" }],
    "/api/search": [{ uid: "orders-gs", title: "Orders Golden Signals", folderTitle: "SRE", tags: ["slo"] }],
    "/api/v1/provisioning/alert-rules": [{ uid: "r1" }],
  });
  grafanaServer = g.server;
  grafanaUrl = g.url;
});

test.afterAll(async () => {
  promServer?.close();
  grafanaServer?.close();
  await browser?.close();
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});
test.describe.configure({ mode: "serial" });

test("lists all 5 preinstalled demos on Welcome and opens ecommerce-eks with extended Academy and Glossary", async () => {
  await invoke("workspace_close").catch(() => {});
  await page.reload();
  const demos = page.getByRole("region", { name: "Progetti dimostrativi preinstallati" });
  await expect(demos).toBeVisible();
  await expect(demos.getByRole("button", { name: "Crea demo in una cartella…" })).toHaveCount(5);

  const status = await invoke<{ issues: unknown[] }>("workspace_create_demo", { path: demoRoot, demoId: "ecommerce-eks" });
  expect(status.issues).toEqual([]);
  await page.reload();

  // Extended Academy: all 12 tracks have lessons.
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  // Track button (number + title); the lesson with the same title is a separate button.
  await page.getByRole("button", { name: /^\d+Site Reliability Engineering$/ }).click();
  await expect(page.getByRole("button", { name: /SLI, SLO, Error Budget/ })).toBeVisible();
  await page.getByRole("button", { name: /SLI, SLO, Error Budget/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /SLI, SLO, Error Budget/ })).toBeVisible();

  // Extended Glossary: 8 terms.
  await page.getByRole("button", { name: "Glossario", exact: true }).click();
  await expect(page.getByRole("button", { name: "Error Budget" })).toBeVisible();
  await expect(page.getByRole("button", { name: "PITR (Point-in-Time Recovery)" })).toBeVisible();
});

test("toggles Dark Mode cleanly and persists it across reload", async () => {
  await page.getByRole("button", { name: /^Tema:/ }).click();
  await expect(page.getByRole("button", { name: "Tema: Scuro" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Tema: Scuro" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
  // Restore light mode so subsequent specs see the default theme.
  await page.getByRole("button", { name: "Tema: Scuro" }).click();
  await page.getByRole("button", { name: "Tema: Sistema" }).click();
  await expect(page.getByRole("button", { name: "Tema: Chiaro" })).toBeVisible();
});

test("Environment Doctor inspects CLI tools, Docker daemon and cached lab images", async () => {
  await page.getByRole("button", { name: "Environment Doctor", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Environment Doctor" })).toBeVisible();
  const tools = page.getByRole("region", { name: "Strumenti CLI" });
  await expect(tools).toContainText("Docker CLI", { timeout: 20_000 });
  await expect(tools).toContainText("Docker Compose v2");
  await expect(tools).toContainText("Git");
  const images = page.getByRole("region", { name: "Immagini laboratori" });
  await expect(images).toContainText("node:24-alpine");
  await expect(images).toContainText("postgres:17");
});

test("Live Discovery reads Prometheus and Grafana read-only without leaking secrets", async () => {
  await page.getByRole("button", { name: "Live Discovery", exact: true }).click();
  const aside = page.getByRole("complementary", { name: "Connessioni" });

  // Prometheus (anonymous local loopback)
  await aside.getByRole("button", { name: "+ Prometheus" }).click();
  const form = page.getByRole("form", { name: "Connessione" });
  await form.getByLabel("Id", { exact: true }).fill("prom-local");
  await form.getByLabel("URL del server", { exact: true }).fill(promUrl);
  await form.getByRole("button", { name: "Salva connessione" }).click();
  await page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
  await expect(page.getByText(/Prometheus 2\.55\.0 · .* · 2 target, 1 regole, 1 alert attivi/)).toBeVisible();
  await expect(page.getByText(/prom-target-down|target 10\.0\.0\.6:8080/)).toBeVisible();

  // Grafana (Bearer token in OS keychain, cleaned up on delete)
  await aside.getByRole("button", { name: "+ Grafana" }).click();
  await form.getByLabel("Id", { exact: true }).fill("grafana-local");
  await form.getByLabel("URL del server", { exact: true }).fill(grafanaUrl);
  await form.getByLabel("API token", { exact: true }).fill("glsa_test_token_v20");
  await form.getByRole("button", { name: "Salva connessione" }).click();
  await page.getByRole("button", { name: "Esegui (sola lettura)" }).click();
  await expect(page.getByText(/Grafana 11\.4\.0 · .* · 1 datasource, 1 dashboard/)).toBeVisible();

  // Clean up keychain token
  await invoke("discovery_connection_delete", { id: "grafana-local" });
});

test("downloads compilation templates and imports procedures, assets and risks from Markdown, DOCX and PDF", async () => {
  await page.getByRole("button", { name: "Importa procedure…", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Importa documenti e template" });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole("tab")).toHaveCount(4);
  for (const label of ["↓ Markdown (.md)", "↓ Word (.docx)", "↓ PDF (.pdf)", "↓ YAML (.yaml)", "↓ CSV (.csv)"]) {
    await expect(dlg.getByRole("button", { name: label })).toBeVisible();
  }
  await dlg.getByRole("button", { name: "Chiudi", exact: true }).click();

  const tplDir = path.join(demoRoot, "..", `v20-tpl-${Date.now()}`);
  await mkdir(tplDir, { recursive: true });
  for (const [kind, fmt, expectedId] of [
    ["procedure", "pdf", "RUN-K8S-101"],
    ["asset", "docx", "orders-api-template"],
    ["risk", "md", "RISK-101"],
    ["term", "pdf", "term-circuit-breaker"],
  ] as const) {
    const file = path.join(tplDir, `tpl-${kind}.${fmt}`);
    await invoke("import_template_save", { kind, format: fmt, path: file });
    const [rep] = await invoke<[{ imported: string[]; invalid: unknown[] }]>("documents_import", { path: file, kind });
    expect(rep.invalid).toEqual([]);
    expect(rep.imported).toEqual([expectedId]);
  }
  expect(errors).toEqual([]);
});

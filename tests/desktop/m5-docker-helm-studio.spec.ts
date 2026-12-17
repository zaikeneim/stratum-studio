import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M5 — Container & Delivery Engineering (E2E-011, E2E-012, E2E-013; WP-5.1..WP-5.6)
// Real WebView2 desktop app + real Rust backend + real Docker Engine + real Helm CLI (v4/v3).
let browser: Browser;
let page: Page;
const stamp = Date.now();
const root = path.resolve(".test-artifacts", `m5-docker-helm-${stamp}`);
const imageRepo = "stratum-e2e-m5";
const imageTag = "0.1.0";
const imageRef = `${imageRepo}:${imageTag}`;
const errors: string[] = [];
const today = new Date().toLocaleDateString("sv-SE");

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(
    async ({ command, args }) => {
      try {
        return await (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } })
          .__TAURI_INTERNALS__.invoke(command, args);
      } catch (e) {
        throw new Error(`invoke(${command}) failed: ${JSON.stringify(e)}`);
      }
    },
    { command, args },
  );
}

test.beforeAll(async () => {
  await mkdir(root, { recursive: true });
  await expect.poll(async () => {
    try { return (await fetch("http://127.0.0.1:9228/json/version")).ok; } catch { return false; }
  }, { timeout: 30_000 }).toBe(true);
  browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
  await expect.poll(() => browser.contexts()[0]?.pages().length ?? 0).toBeGreaterThan(0);
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.waitForLoadState("domcontentloaded");
  await invoke("workspace_create", { path: root, name: "M5 Delivery", kind: "company", starter: false });
  await page.reload();
  await expect(page.getByRole("button", { name: "Docker Image Studio", exact: true })).toBeVisible({ timeout: 15_000 });
});

test.afterAll(async () => {
  try {
    execFileSync("docker", ["rmi", "-f", imageRef], { stdio: "ignore", timeout: 15_000 });
  } catch {
    /* ignore if image was never built */
  }
  if (page && !page.isClosed()) await invoke("workspace_close").catch(() => {});
  await browser?.close();
});

test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});

test.describe.configure({ mode: "serial" });

test("E2E-011 & E2E-012: Dockerfile wizard, stage designer, controlled local build, inspection, honest scans & sandboxed smoke test", async () => {
  test.setTimeout(120_000);
  await page.getByRole("button", { name: "Docker Image Studio", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Docker Image Studio" })).toBeVisible();

  // Verify 11 versioned templates loaded across ecosystems, including Go Distroless tradeoff note.
  await expect(page.getByText(/Template versionati \(11\)/)).toBeVisible();
  await page.getByRole("button", { name: /Go \(Multi-stage/i }).click();
  await expect(page.getByText(/Trade-off immagine minimale \/ distroless/i)).toBeVisible();

  // Visual Build Stage Designer: add a stage and verify strip updates.
  await page.getByRole("button", { name: /Aggiungi stage/i }).click();
  await expect(page.getByText(/Visual Build Stage Designer \(3 stage\)/)).toBeVisible();
  await page.getByRole("button", { name: /Rimuovi stage tests-3/i }).click();
  await expect(page.getByText(/Visual Build Stage Designer \(2 stage\)/)).toBeVisible();

  // Generate & open in Monaco editor + verify best-practice lint panel (0 errors, 0 warnings on Go Distroless).
  await page.getByRole("button", { name: /Genera e apri nell'editor/i }).click();
  await expect(page.getByText(/Validazione best practice/i)).toBeVisible();
  await expect(page.getByText(/0 errori, 0 avvisi lint/i)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("textbox", { name: "Editor Dockerfile" })).toBeAttached();

  // Prepare a self-contained Node.js build context inside the workspace using locally cached `node:24-alpine`
  // so real `docker build`, `docker image inspect`, honest scanner reporting and sandboxed smoke test run cleanly offline.
  const ctxDir = path.join(root, "containers", "m5-e2e-api");
  await mkdir(ctxDir, { recursive: true });
  await writeFile(
    path.join(ctxDir, "server.js"),
    [
      'const http = require("node:http");',
      'const server = http.createServer((req, res) => {',
      '  if (req.url === "/health/ready" || req.url === "/health/live") {',
      '    res.writeHead(200, { "content-type": "application/json" });',
      '    res.end(JSON.stringify({ status: "ok" }));',
      '    return;',
      '  }',
      '  res.writeHead(200, { "content-type": "text/plain" });',
      '  res.end("m5-ok");',
      '});',
      'process.on("SIGTERM", () => server.close(() => process.exit(0)));',
      'server.listen(3000, "0.0.0.0");',
      "",
    ].join("\n"),
    "utf8",
  );

  const dockerfile = [
    "# syntax=docker/dockerfile:1.7",
    "FROM node:24-alpine AS runtime",
    "WORKDIR /app",
    "COPY --chown=node:node server.js ./server.js",
    'LABEL org.opencontainers.image.title="M5 E2E API"',
    "USER node",
    "EXPOSE 3000",
    'HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD node -e "fetch(\'http://127.0.0.1:3000/health/ready\').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"',
    'CMD ["node", "server.js"]',
    "",
  ].join("\n");

  const dockerignore = ".git\nnode_modules\n.env\n*.log\n";
  const templates = await invoke<{ id: string; spec: Record<string, unknown> }[]>("docker_templates");
  const nodeTmpl = templates.find((t) => t.id === "node-express") ?? templates[0];
  const spec = {
    ...nodeTmpl.spec,
    id: "m5-e2e-api",
    name: "M5 E2E API",
    build_context: "containers/m5-e2e-api",
    platform: null,
    build_target: null,
    registry: "",
    repository: imageRepo,
    tag: imageTag,
    user: "node",
    uid: 1000,
    gid: 1000,
    expose_ports: [3000],
    entrypoint: [],
    cmd: ["node", "server.js"],
    stages: [
      {
        name: "runtime",
        role: "runtime",
        base_image: "node:24-alpine",
        base_digest: null,
        workdir: "/app",
        args: [],
        env: [],
        copies: [{ src: "server.js", dst: "./server.js", from_stage: null, chown: "node:node" }],
        run_commands: [],
        cache_mounts: [],
        secret_mounts: [],
      },
    ],
    selected_files: ["Dockerfile", ".dockerignore"],
    distroless_tradeoff: null,
    linked_architecture: null,
    linked_node: null,
  };

  await invoke("docker_design_save", {
    spec,
    files: [
      { path: "Dockerfile", language: "dockerfile", content: dockerfile },
      { path: ".dockerignore", language: "plaintext", content: dockerignore },
    ],
  });

  // Reload to load the saved design from workspace `containers/m5-e2e-api/`
  await page.reload();
  await page.getByRole("button", { name: "Docker Image Studio", exact: true }).click();
  await expect(page.getByText(/Design nel workspace \(1\)/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(imageRef).first()).toBeVisible();

  // Switch to Build, Analysis & Smoke Test tab
  await page.getByRole("tab", { name: /Build, Analisi & Smoke Test/i }).click();

  // 1. Pre-flight check
  await page.getByRole("button", { name: "Verifica pre-flight", exact: true }).click();
  await expect(page.getByText(/demone attivo/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Comando strutturato:/i)).toBeVisible();

  // 2. Real controlled local build
  await page.getByRole("button", { name: /Avvia build locale/i }).click();
  await expect(page.getByText(/Esito: RIUSCITA/i)).toBeVisible({ timeout: 60_000 });

  // Verify audit trail written in `audit/docker-YYYY-MM.jsonl`
  const auditDir = path.join(root, "audit");
  const auditFiles = (await readdir(auditDir)).filter((f) => f.startsWith("docker-") && f.endsWith(".jsonl"));
  expect(auditFiles.length).toBeGreaterThan(0);
  const auditContent = await readFile(path.join(auditDir, auditFiles[0]), "utf8");
  expect(auditContent).toContain('"action":"build"');

  // 3. Post-build real image inspection (non-root verified)
  await expect(page.getByText(/node \(non-root\)/i)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Istruzione layer/i)).toBeVisible();

  // 4. CVE / SBOM scans: honest reporting (missing trivy/syft MUST report "Non eseguito")
  await page.getByRole("button", { name: /Scansione CVE \/ SBOM/i }).click();
  await expect(page.getByText("Trivy", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Non eseguito/i).first()).toBeVisible();

  // 5. Sandboxed smoke test (non-root + HTTP /health/ready + SIGTERM + cleanup)
  await page.getByRole("button", { name: /Esegui smoke test/i }).click();
  await expect(page.getByText(/Esito smoke test: SUPERATO/i)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/Cleanup: eseguito/i)).toBeVisible();

  expect(errors).toEqual([]);
});

test("E2E-013 & WP-5.4..5.6: workload association without duplicate Deployments, Helm Studio CLI lint/template & Docker troubleshooting runbooks", async () => {
  // Create an architecture modeling Application (`nodejs-api`) bound to Workload (`k8s-deployment`) + `k8s-service` (§16.2).
  await invoke("doc_save", {
    request: {
      original_id: null,
      base_revision: null,
      meta: {
        id: "arch-m5-delivery",
        kind: "architecture",
        title: "Architettura Delivery M5",
        scenario: "to-be",
        level: "component",
        environment: "lab",
        criticality: "high",
        nodes: [
          {
            id: "api",
            name: "demo-api",
            element_type: "container",
            component: "nodejs-api",
            technology: "Node.js",
            position: { x: 80, y: 80 },
            properties: { port: 3000, health_endpoint: "/health/ready" },
          },
          {
            id: "dep",
            name: "demo-api-workload",
            element_type: "container",
            component: "k8s-deployment",
            technology: "Kubernetes Deployment",
            position: { x: 320, y: 80 },
            properties: { replicas: 2, requests_limits: true, readiness_probe: true },
          },
          {
            id: "svc",
            name: "demo-api-svc",
            element_type: "component",
            component: "k8s-service",
            technology: "Kubernetes Service",
            position: { x: 560, y: 80 },
            properties: { type: "ClusterIP", port: 80 },
          },
        ],
        relationships: [
          { id: "r1", source: "dep", target: "api", kind: "deployment", label: "deploya" },
          { id: "r2", source: "svc", target: "dep", kind: "routing", label: "instrada" },
        ],
      },
      body: "Architettura di test M5 per verifica associazione immagine e separazione workload/applicazione.",
      bump: null,
      note: null,
      today,
    },
  });

  // Reload so Docker Image Studio picks up the new architecture in its dropdown
  await page.reload();
  await page.getByRole("button", { name: "Docker Image Studio", exact: true }).click();
  await page.getByRole("tab", { name: /Kubernetes, Helm & Kind/i }).click();

  await page.locator("#int-arch").selectOption("arch-m5-delivery");
  await expect(page.locator("#int-node")).toContainText("demo-api-workload");
  await page.locator("#int-node").selectOption("dep");
  await page.getByRole("button", { name: "Associa al nodo", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`associata al nodo "dep"`);

  // Verify generated push command is displayed (never auto-pushed)
  await expect(page.getByText(`docker push "${imageRef}"`)).toBeVisible();

  // Verify `config_preview` emits EXACTLY ONE Deployment (no duplicate for nodejs-api + k8s-deployment) with our exact image!
  const preview = await invoke<{ files: { path: string; text: string }[] }>("config_preview", {
    id: "arch-m5-delivery",
    options: { target: "kubernetes", namespace: "application", registry: "registry.example.com/m5", tag: "0.1.0" },
  });
  const deploymentFiles = preview.files.filter((f) => f.text.includes("kind: Deployment"));
  expect(deploymentFiles).toHaveLength(1);
  expect((deploymentFiles[0].text.match(/kind: Deployment/g) ?? []).length).toBe(1);
  expect(deploymentFiles[0].text).toContain(`image: ${imageRef}`);
  expect(deploymentFiles[0].text).toContain("replicas: 2");

  // WP-5.5: Helm Studio — Release Designer, selective resource generation, real Helm CLI lint + template, generated-only lifecycle
  await page.getByRole("button", { name: "Helm Studio", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Helm Studio" })).toBeVisible();
  await expect(page.getByText(/Helm CLI rilevata:/i)).toBeVisible({ timeout: 10_000 });

  // Create a fresh release draft `demo-m5`, set namespace, regenerate chart and save into `infrastructure/helm/`
  await page.locator("#hm-new-name").fill("demo-m5");
  await page.getByRole("button", { name: "Crea bozza release Helm", exact: true }).click();
  await expect(page.getByRole("status")).toContainText('Nuova bozza release "demo-m5"');
  await page.locator("#hm-ns").fill("application");
  await page.getByRole("button", { name: /Rigenera chart/i }).click();
  await page.getByRole("button", { name: /Salva release e chart/i }).click();
  await expect(page.getByRole("status")).toContainText('Release "demo-m5" e chart salvati');

  // Verify selective resources in Chart & Schema tab: service & pdb emitted, disabled ingress & servicemonitor omitted
  await page.getByRole("tab", { name: /Chart & Schema/i }).click();
  await expect(page.getByRole("button", { name: "Chart.yaml", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "values.schema.json", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "templates/deployment.yaml", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "templates/service.yaml", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "templates/ingress.yaml", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "templates/servicemonitor.yaml", exact: true })).toHaveCount(0);

  // Run real Helm CLI lint & template validation (verifies Helm 4 / Helm 3 compatibility)
  await page.getByRole("tab", { name: /Lint, Template & Inspection/i }).click();
  await page.getByRole("button", { name: /Esegui Lint \+ Template CLI/i }).click();
  await expect(page.getByText(/Esito: VALIDAZIONE SUPERATA/i)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/CLI lint: passed · CLI template: passed/i)).toBeVisible();

  // Verify Lifecycle Commands tab shows generated-only operations & Helm 3/4 notes (Bash + PowerShell)
  await page.getByRole("tab", { name: /Operazioni & Lifecycle/i }).click();
  await expect(page.getByText(/Differenze Helm 3 e Helm 4/i)).toBeVisible();
  await expect(page.getByText(/helm upgrade --install "demo-m5"/i).first()).toBeVisible();
  await page.getByRole("button", { name: "PowerShell", exact: true }).click();
  await expect(page.getByText(/helm rollback "demo-m5"/i).first()).toBeVisible();

  // Sync Docker image into Helm release values from Docker Image Studio
  await page.getByRole("button", { name: "Docker Image Studio", exact: true }).click();
  await page.getByRole("tab", { name: /Kubernetes, Helm & Kind/i }).click();
  // Reload Helm releases list by refreshing page so dropdown contains demo-m5
  await page.reload();
  await page.getByRole("button", { name: "Docker Image Studio", exact: true }).click();
  await page.getByRole("tab", { name: /Kubernetes, Helm & Kind/i }).click();
  await page.getByRole("button", { name: "Aggiorna values Helm", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(`Immagine "${imageRef}" sincronizzata`);

  // WP-5.6: Verify Docker troubleshooting runbooks (UNI-DOCKER-001..005) & new Docker commands
  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
  await page.getByRole("button", { name: /Libreria universale/i }).click();
  await expect(page.getByText("UNI-DOCKER-001", { exact: true })).toBeVisible();
  await expect(page.getByText("UNI-DOCKER-005", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Command Studio", exact: true }).click();
  await page.getByRole("button", { name: "docker", exact: true }).click();
  await expect(page.getByText(/Verifica statica del Dockerfile \(--check\)/i)).toBeVisible();

  expect(errors).toEqual([]);
});

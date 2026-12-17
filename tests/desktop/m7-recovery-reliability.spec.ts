import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M7 — Recovery & Reliability Engineering (E2E-017, WP-7.1..WP-7.5)
// Real WebView2 desktop app + real Rust backend: advanced Backup Strategy rules (storage vs RTO,
// replica != backup, 7 technologies), Recovery Report (§22.10), DR Plan & Recovery Dependency Graph
// with structural hazards and manual reorder, 5-source Drift & Review-required Impact Analysis,
// and Capacity Planning & FinOps with mandatory price provenance.
let browser: Browser;
let page: Page;
const stamp = Date.now();
const root = path.resolve(".test-artifacts", `m7-recovery-${stamp}`);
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
  await invoke("workspace_create", { path: root, name: "M7 Recovery", kind: "company", starter: false });
  await page.reload();
  await expect(page.getByRole("button", { name: "Backup & DR", exact: true })).toBeVisible({ timeout: 15_000 });
});

test.afterAll(async () => {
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

test("E2E-017 & WP-7.1..7.3: advanced backup assessment, offline K8s restore validation report & DR Plan Recovery Dependency Graph", async () => {
  // Seed assets + architecture modeling VPC -> DB -> Keycloak -> Orders API
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: { id: "asset-pg", kind: "asset", title: "Orders PostgreSQL", asset_type: "database", criticality: "critical", evidence: "declared", tech: ["postgresql"], version: "17.2" },
      body: "Database primario ordini", bump: null, note: null, today,
    },
  });
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: { id: "asset-api", kind: "asset", title: "Orders API", asset_type: "service", criticality: "high", evidence: "declared", tech: ["nodejs"], version: "1.0.0", replicas: 3 },
      body: "Servizio API ordini", bump: null, note: null, today,
    },
  });
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: {
        id: "arch-m7-core", kind: "architecture", title: "E-Commerce M7 Core",
        scenario: "as-is", level: "container", environment: "prod", criticality: "critical",
        nodes: [
          { id: "net", name: "Prod VPC", element_type: "container", component: "vpc", technology: "AWS VPC", position: { x: 0, y: 0 } },
          { id: "db", name: "Orders DB", element_type: "container", component: "postgresql", technology: "PostgreSQL", asset_id: "asset-pg", position: { x: 200, y: 0 }, properties: { version: "17.2" } },
          { id: "api", name: "orders-api", element_type: "container", component: "k8s-deployment", technology: "Kubernetes Deployment", asset_id: "asset-api", facts: { replicas: 3 }, properties: { replicas: 3, image: "registry.example.com/orders:1.0.0" }, position: { x: 400, y: 0 } },
        ],
        relationships: [
          { id: "r1", source: "net", target: "db", kind: "containment", label: "ospita" },
          { id: "r2", source: "api", target: "db", kind: "database", label: "SQL" },
        ],
      },
      body: "Architettura di test M7", bump: null, note: null, today,
    },
  });

  // WP-7.1: Create PG strategy with Glacier Deep Archive (RTO mismatch), replica_only=true, and self-referential destination
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: {
        id: "BKS-001", kind: "backup_strategy", title: "Orders DB Cold Archive",
        asset: "asset-pg", technology: "postgresql", method: "physical-pitr",
        rpo_minutes: 15, rpo_estimate_minutes: 5, rto_minutes: 60, rto_estimate_minutes: 45,
        frequency_hours: 24, log_interval_minutes: 5, retention_days: 30,
        storage_class: "s3-glacier-deep-archive", destination: "local volume on asset-pg",
        replica_only: true, encrypted: true, copies: 3, media_types: 2, offsite: true, immutable: true,
      },
      body: "Strategia con criticità di storage e replica", bump: null, note: null, today,
    },
  });

  // WP-7.1 + WP-7.3: Create Kubernetes GitOps reconstruction strategy and run offline restore validation
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: {
        id: "BKS-002", kind: "backup_strategy", title: "Cluster GitOps Manifests",
        technology: "kubernetes", method: "gitops-manifests",
        rpo_minutes: 60, rto_minutes: 30, frequency_hours: 1, retention_days: 30,
        storage_class: "s3-standard", encrypted: true, copies: 3, media_types: 2, offsite: true, immutable: true, owner: "Platform",
      },
      body: "Ricostruzione dichiarativa GitOps", bump: null, note: null, today,
    },
  });

  await page.reload();
  await page.getByRole("button", { name: "Backup & DR", exact: true }).click();
  await page.getByRole("complementary", { name: "Strategie di backup" }).getByRole("button", { name: /BKS-001/ }).click();

  const assessPanel = page.getByRole("region", { name: "Valutazione della strategia" });
  await expect(assessPanel).toContainText(/la replica NON è un backup/i);
  await expect(assessPanel).toContainText(/s3-glacier-deep-archive.*incompatibile con RTO/i);
  await expect(assessPanel).toContainText(/stima dichiarata/i);

  // Execute offline Kubernetes declarative reconstruction validation (WP-7.3, §22.9–22.10)
  await page.getByRole("complementary", { name: "Strategie di backup" }).getByRole("button", { name: /BKS-002/ }).click();
  const lab = page.getByRole("region", { name: "Backup Validation Lab" });
  await lab.getByRole("button", { name: "Esegui validazione", exact: true }).click();
  await expect(lab.getByRole("status")).toContainText(/BVR-001: Superato/, { timeout: 30_000 });
  const rep = await invoke<{ meta: Record<string, unknown>; body: string }>("doc_get", { id: "BVR-001" });
  expect(rep.meta.scenario).toBe("k8s-reconstruct");
  expect(rep.meta.environment).toBe("lab-offline-reconstruction");
  expect(Number(rep.meta.passed_checks)).toBeGreaterThanOrEqual(4);
  expect(Number(rep.meta.not_executed_checks)).toBeGreaterThanOrEqual(2);
  expect(rep.body).toContain("simulazione di laboratorio");

  // WP-7.2: DR Plan & Recovery Dependency Graph
  await page.getByRole("tab", { name: "DR Plan & Recovery Graph", exact: true }).click();
  await page.locator("#drp-new-title").fill("DR Core E-Commerce");
  await page.getByRole("button", { name: "Crea bozza piano DR", exact: true }).click();
  await expect(page.getByRole("status")).toContainText('Bozza piano DR "DRP-001"');

  // Verify derived order & structural hazard (backup repo self-dependency on asset-pg)
  const hazards = page.getByRole("region", { name: "Rischi strutturali del ripristino" });
  await expect(hazards).toContainText(/fa riferimento al sistema stesso da ripristinare/i);

  // Reorder Orders API ahead of Orders DB and verify explicit order-inversion warning
  await page.getByRole("button", { name: "Anticipa orders-api", exact: true }).click();
  await expect(hazards).toContainText(/Ordine manuale invertito/i);

  // Save DR plan and confirm persistence on disk
  await page.getByRole("button", { name: /Salva piano DR/i }).click();
  await expect(page.getByRole("status")).toContainText('Piano DR "DRP-001" salvato');
  const savedPlan = JSON.parse(await readFile(path.join(root, "dr-plans", "DRP-001.json"), "utf8"));
  expect(savedPlan.id).toBe("DRP-001");
  expect(savedPlan.custom_order.length).toBeGreaterThan(0);

  expect(errors).toEqual([]);
});

test("WP-7.4 & WP-7.5: 5-source Architecture Drift, Review-required impact without rewriting runbooks & Capacity/FinOps provenance", async () => {
  // Seed a sanitized Kubernetes Live Discovery snapshot with replica & image drift + shadow workload
  await mkdir(path.join(root, "discovery"), { recursive: true });
  await writeFile(
    path.join(root, "discovery", "k8s-prod.json"),
    JSON.stringify({
      type: "kubernetes",
      connection: "k8s-prod",
      workloads: [
        { kind: "Deployment", namespace: "app", name: "orders-api", replicas: 1, ready: 1, images: ["registry.example.com/orders:2.0.0"] },
        { kind: "Deployment", namespace: "app", name: "shadow-cron", replicas: 1, ready: 1, images: ["registry.example.com/shadow:1.0.0"] },
      ],
    }),
    "utf8",
  );

  // Seed custom runbook + SLO referencing arch-m7-core / asset-api
  const customRunbookBody = "## Procedura personalizzata\n\nNon sovrascrivere automaticamente questo runbook.\n";
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: {
        id: "RUN-API-001", kind: "procedure", title: "Triage Orders API",
        domain: "application", category: "triage", risk: "read-only", validation: "draft",
        environments: ["prod"], architectures: ["arch-m7-core"], assets: ["asset-api"],
      },
      body: customRunbookBody, bump: null, note: null, today,
    },
  });
  await invoke("doc_save", {
    request: {
      original_id: null, base_revision: null,
      meta: {
        id: "SLO-001", kind: "slo", title: "Orders API Availability",
        asset: "asset-api", architecture: "arch-m7-core", indicator: "availability", target_pct: 99.9, window_days: 30,
      },
      body: "Disponibilità API", bump: null, note: null, today,
    },
  });

  await page.reload();
  await page.getByRole("button", { name: "Architecture Drift", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Architecture Drift/i })).toBeVisible();

  const matrix = page.getByRole("region", { name: "Matrice di confronto fonti" });
  await expect(matrix).toContainText("Drift confermato");
  await expect(matrix).toContainText("orders-api");
  await expect(matrix).toContainText("shadow-cron");
  await expect(matrix).toContainText("Non rilevato");
  await expect(matrix).toContainText("secrets / NetworkPolicy / TLS runtime");

  // Impact Analysis marks RUN-API-001, SLO-001, BKS-001, DRP-001 as Review required without altering RUN-API-001 on disk
  const impact = page.getByRole("region", { name: /Impatto su runbook/i });
  await expect(impact).toContainText("Review required");
  await expect(impact).toContainText("RUN-API-001");
  await expect(impact).toContainText("SLO-001");
  await expect(impact).toContainText("DRP-001");
  const rbAfter = await invoke<{ body: string }>("doc_get", { id: "RUN-API-001" });
  expect(rbAfter.body).toContain("Non sovrascrivere automaticamente questo runbook.");

  // WP-7.5: Capacity Planning & FinOps inside Product Governance
  await page.getByRole("button", { name: "Product Governance", exact: true }).click();
  await page.getByRole("tab", { name: "Capacity & FinOps", exact: true }).click();

  await page.locator("#fin-new").fill("Capacity Prod 2027");
  await page.getByRole("button", { name: "Crea bozza piano Capacity FinOps", exact: true }).click();
  await expect(page.getByRole("status")).toContainText('Bozza "CAP-001"');

  // Import workloads from architecture
  await page.getByRole("button", { name: /Importa da architettura/i }).click();
  await expect(page.getByRole("status")).toContainText(/Importati 3 workload/i);

  // Add cost item WITHOUT source -> backend MUST reject missing provenance (§26.6)
  await page.getByRole("button", { name: /Aggiungi voce costo/i }).click();
  await page.getByRole("button", { name: /Salva piano/i }).click();
  await expect(page.getByRole("alert")).toContainText(/fonte listino obbligatoria/i);

  // Fill mandatory provenance (source, region, date) + unit price & quantity -> save succeeds
  await page.getByLabel("Descrizione costo 1").fill("Cluster EKS Worker Nodes");
  await page.getByLabel("Quantità costo 1").fill("3");
  await page.getByLabel("Prezzo unitario 1").fill("140");
  await page.getByLabel("Fonte listino 1").fill("AWS EC2 On-Demand Pricing eu-south-1");
  await page.getByRole("button", { name: /Salva piano/i }).click();
  await expect(page.getByRole("status")).toContainText('Piano "CAP-001" salvato');

  const kpis = page.getByRole("region", { name: "Riepilogo capacità e costi" });
  await expect(kpis).toContainText("420,00 €");

  const savedFinops = JSON.parse(await readFile(path.join(root, "finops", "CAP-001.json"), "utf8"));
  expect(savedFinops.id).toBe("CAP-001");
  expect(savedFinops.cost_items[0].source).toBe("AWS EC2 On-Demand Pricing eu-south-1");

  expect(errors).toEqual([]);
});

import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M3 — Technology Pack Foundation (E2E-002, WP-3.1..WP-3.6, §32.5) on the real desktop app:
// real WebView2, real Rust pack loader, Keycloak model pack activation across all modules,
// real workspace Technology Dashboard, safe deactivation preserving user customizations & architectures,
// Pack Builder draft workflow, security rejection of malicious packs, and rollback.
let browser: Browser;
let page: Page;
const stamp = Date.now();
const root = path.resolve(".test-artifacts", `m3-packs-${stamp}`);
const badPackDir = path.resolve(".test-artifacts", `m3-bad-pack-${stamp}`);
const v2PackDir = path.resolve(".test-artifacts", `m3-nats-v2-${stamp}`);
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

test.beforeAll(async () => {
  await mkdir(root, { recursive: true });
  browser = await chromium.connectOverCDP("http://127.0.0.1:9228");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.waitForLoadState("domcontentloaded");
  await invoke("workspace_create", { path: root, name: "M3 Packs", kind: "company", starter: false });
  await page.reload();
  await expect(page.getByRole("button", { name: "Technology Catalog", exact: true })).toBeVisible({ timeout: 15000 });
});

test.afterAll(async () => {
  if (page) await invoke("workspace_close").catch(() => {});
  await browser?.close();
});

test("E2E-002: activate Keycloak model pack across all modules, verify real dashboard, and deactivate safely", async () => {
  await page.getByRole("button", { name: "Technology Catalog", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Technology Catalog" })).toBeVisible();

  // Baseline: 12 active core packs out of 13 installed (Keycloak available, inactive).
  await expect(page.getByText(/12 attivi su 13 Technology Pack installati/)).toBeVisible();

  // Search and select Keycloak; inspect real coverage denominator before activating.
  const search = page.getByRole("searchbox", { name: "Cerca tecnologia o pack" });
  await search.fill("Keycloak");
  await page.getByRole("button", { name: /Keycloak.*Identity and Access/i }).click();
  await expect(page.getByRole("heading", { name: "Keycloak", exact: true })).toBeVisible();
  await expect(page.getByText("7 / 8 dimensioni coperte")).toBeVisible();
  await expect(page.getByText("Non attivo")).toBeVisible();

  // Activate Keycloak in workspace.
  await page.getByRole("button", { name: "Attiva nel workspace" }).click();
  await expect(page.getByRole("status")).toContainText('Technology Pack "keycloak" attivato');
  await expect(page.getByText("Attivo nel workspace")).toBeVisible();
  await expect(page.getByText(/13 attivi su 13 Technology Pack installati/)).toBeVisible();

  // Verify Keycloak is immediately live across Academy, Glossary, Command Studio, Runbook Studio,
  // Architecture Studio palette, and Infrastructure Studio templates.
  await page.getByRole("button", { name: "Academy", exact: true }).click();
  await expect(page.getByText("Keycloak & Identity Engineering")).toBeVisible();

  await page.getByRole("button", { name: "Glossario", exact: true }).click();
  await expect(page.getByText("Token Exchange (RFC 8693)")).toBeVisible();

  await page.getByRole("button", { name: "Command Studio", exact: true }).click();
  await page.getByRole("button", { name: "keycloak", exact: true }).click();
  await expect(page.getByText("Verifica health e readiness su porta management")).toBeVisible();

  await page.getByRole("button", { name: "Runbook Studio", exact: true }).click();
  await page.getByRole("button", { name: /Libreria universale/i }).click();
  await expect(page.getByText("UNI-KC-009", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Infrastructure Studio", exact: true }).click();
  await page.getByRole("button", { name: /Da template/i }).click();
  await expect(page.getByText("Keycloak · Dockerfile produzione ottimizzato")).toBeVisible();
  await page.keyboard.press("Escape");

  // Save a workspace asset, architecture using keycloak-server, and a customized Keycloak glossary term.
  await invoke("doc_save", {
    request: {
      original_id: null,
      base_revision: null,
      meta: {
        id: "asset-kc-prod",
        kind: "asset",
        title: "Keycloak IAM Prod",
        asset_type: "service",
        criticality: "critical",
        evidence: "declared",
        tech: ["keycloak"],
        version: "26.2.1",
      },
      body: "IAM centrale",
      bump: null,
      note: null,
      today,
    },
  });
  await invoke("doc_save", {
    request: {
      original_id: null,
      base_revision: null,
      meta: {
        id: "arch-iam-m3",
        kind: "architecture",
        title: "Architettura IAM M3",
        scenario: "as-is",
        level: "container",
        environment: "prod",
        criticality: "critical",
        nodes: [
          {
            id: "kc",
            name: "keycloak-prod",
            element_type: "container",
            component: "keycloak-server",
            technology: "Keycloak",
            asset_id: "asset-kc-prod",
            position: { x: 0, y: 0 },
          },
        ],
        relationships: [],
      },
      body: "Architettura IAM",
      bump: null,
      note: null,
      today,
    },
  });
  const pkce = await invoke<{ revision: string; meta: Record<string, unknown>; body: string }>("doc_get", { id: "term-kc-pkce" });
  await invoke("doc_save", {
    request: {
      original_id: "term-kc-pkce",
      base_revision: pkce.revision,
      meta: { ...pkce.meta, title: "PKCE (standard aziendale)" },
      body: pkce.body,
      bump: null,
      note: null,
      today,
    },
  });

  // Reopen Technology Catalog → Keycloak Dashboard must report real workspace counts!
  await page.reload();
  await page.getByRole("button", { name: "Technology Catalog", exact: true }).click();
  await page.getByRole("searchbox", { name: "Cerca tecnologia o pack" }).fill("Keycloak");
  await page.getByRole("button", { name: /Keycloak.*Identity and Access/i }).click();
  await expect(page.getByText("Keycloak IAM Prod")).toBeVisible();
  await expect(page.getByText("Architettura IAM M3")).toBeVisible();
  await expect(page.getByText("PKCE (standard aziendale)")).toBeVisible();
  await expect(page.getByText("26.2.1", { exact: true })).toBeVisible();

  // Deactivate Keycloak: user customization and existing architecture MUST stay intact with 0 workspace issues!
  await page.getByRole("button", { name: "Disattiva pack" }).click();
  await expect(page.getByRole("status")).toContainText("Personalizzazioni e architetture esistenti preservate");
  const st = await invoke<{ issues: unknown[] }>("workspace_status");
  expect(st.issues).toEqual([]);
  const keptTerm = await invoke<{ title: string }>("doc_get", { id: "term-kc-pkce" });
  expect(keptTerm.title).toBe("PKCE (standard aziendale)");
  const keptArch = await invoke<{ title: string }>("doc_get", { id: "arch-iam-m3" });
  expect(keptArch.title).toBe("Architettura IAM M3");
  expect(errors).toEqual([]);
});

test("WP-3.6 & §32.5: Pack Builder creates draft pack, malicious import is rejected, and version rollback works", async () => {
  await page.getByRole("button", { name: "Technology Catalog", exact: true }).click();

  // Create a custom pack via the Pack Builder wizard UI.
  await page.getByRole("button", { name: "Nuovo pack (Builder)" }).click();
  await page.getByLabel("ID pack (slug minuscolo)*").fill("nats-demo");
  await page.getByLabel("Nome tecnologia*").fill("NATS Demo");
  await page.getByLabel("Descrizione*").fill("Pack dimostrativo creato dal Builder.");
  await page.getByLabel("Autore*").fill("Platform Team");
  await page.getByLabel("Licenza*").fill("Apache-2.0");
  await page.getByLabel("Documentazione ufficiale (https://)").fill("https://docs.nats.io/");

  await page.getByRole("button", { name: "Aggiungi componente" }).click();
  await page.getByRole("button", { name: "Aggiungi concetto" }).click();
  await page.getByLabel("Titolo termine 1").fill("NATS Subject");
  await page.getByLabel("Definizione termine 1").fill("Canale gerarchico publish/subscribe.");
  await page.getByLabel("Esempio termine 1").fill("orders.eu.created");
  await page.getByLabel("Rilevanza operativa termine 1").fill("Definisce il routing dei messaggi.");

  await page.getByRole("button", { name: "Crea Technology Pack (bozza)" }).click();
  const alertBox = page.getByRole("alert");
  await expect(alertBox).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText('Technology Pack "NATS Demo" creato in stato bozza (draft)');
  await expect(page.getByText("Bozza", { exact: true })).toBeVisible();

  // Prepare a malicious pack directory containing an executable shell script (.sh) and try importing it via UI.
  await mkdir(badPackDir, { recursive: true });
  await writeFile(
    path.join(badPackDir, "pack.yaml"),
    "apiVersion: stratum.io/v1\nkind: TechnologyPack\nmetadata:\n  id: evil-pack\n  name: Evil\n  description: Bad\n  category: custom\n  packVersion: 1.0.0\n  schemaVersion: 1\n  minStratumVersion: 2.0.0\n  contentVersion: 1.0.0\n  author: Bad\n  license: MIT\n  validationStatus: draft\nspec:\n  documentation:\n    official: https://example.com/docs\n",
  );
  await writeFile(path.join(badPackDir, "exploit.sh"), "#!/bin/sh\necho pwned\n");

  await page.getByRole("button", { name: "Importa pack…" }).click();
  await page.getByLabel("Percorso cartella o .zip:").fill(badPackDir);
  await page.getByRole("button", { name: "Importa e valida" }).click();
  await expect(page.getByRole("alert")).toContainText(/non ammesso nei Technology Pack/i);

  // Import a valid v0.2.0 update for nats-demo, then roll back to v0.1.0 from the UI!
  await mkdir(v2PackDir, { recursive: true });
  await writeFile(
    path.join(v2PackDir, "pack.yaml"),
    "apiVersion: stratum.io/v1\nkind: TechnologyPack\nmetadata:\n  id: nats-demo\n  name: NATS Demo\n  description: Aggiornamento v0.2.0\n  category: custom\n  packVersion: 0.2.0\n  schemaVersion: 1\n  minStratumVersion: 2.0.0\n  contentVersion: 0.2.0\n  author: Platform Team\n  license: Apache-2.0\n  validationStatus: draft\nspec:\n  documentation:\n    official: https://docs.nats.io/\n",
  );
  await page.getByLabel("Percorso cartella o .zip:").fill(v2PackDir);
  await page.getByRole("button", { name: "Importa e valida" }).click();
  await expect(page.getByRole("status")).toContainText("(0.2.0) importato nel workspace");

  await page.getByRole("tab", { name: "Contenuti, Integrità & Rollback" }).click();
  await expect(page.getByText(/v0\.1\.0/)).toBeVisible();
  await page.getByRole("button", { name: "Ripristina versione" }).first().click();
  await expect(page.getByRole("status")).toContainText("ripristinato alla versione 0.1.0");
  expect(errors).toEqual([]);
});

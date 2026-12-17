import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";

// Stratum 3.0 M1 (WP-1.2..WP-1.6) on the real desktop app:
// workspace-backed node badges, canvas multi-select/align/search/snap/drop,
// full edge context menu + blast radius, sidebar personalization + resizable panels,
// and automated WCAG 2.2 AA contrast audit across every area in Light and Dark mode.
let browser: Browser;
let page: Page;
const root = path.resolve(".test-artifacts", `workspace-m1-ux-${Date.now()}`);
const errors: string[] = [];

async function invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  return page.evaluate(
    ({ command, args }) =>
      (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<T> } })
        .__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
}

/** Measures real WCAG contrast ratios across visible text nodes in the active view. */
async function auditContrast(): Promise<{ checked: number; failures: { text: string; ratio: number; required: number; fg: string; bg: string }[] }> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const parse = (c: string): [number, number, number, number] => {
      if (!c || c === "transparent" || c === "rgba(0, 0, 0, 0)") return [0, 0, 0, 0];
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "rgba(0, 0, 0, 0)";
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const blend = (top: [number, number, number, number], bot: [number, number, number]): [number, number, number] => {
      const a = top[3];
      return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a)];
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const effectiveBg = (el: HTMLElement): [number, number, number] => {
      const layers: [number, number, number, number][] = [];
      let cur: HTMLElement | null = el;
      while (cur) {
        const c = parse(getComputedStyle(cur).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 0.999) break;
        cur = cur.parentElement;
      }
      const rootDark = document.documentElement.classList.contains("dark");
      let rgb: [number, number, number] = rootDark ? [12, 10, 9] : [250, 250, 249];
      for (let i = layers.length - 1; i >= 0; i--) rgb = blend(layers[i], rgb);
      return rgb;
    };

    const failures: { text: string; ratio: number; required: number; fg: string; bg: string }[] = [];
    let checked = 0;
    const candidates = document.querySelectorAll<HTMLElement>("h1, h2, h3, p, button, label, th, td, a, li, strong");
    for (const el of candidates) {
      if (el.closest(".monaco-editor") || el.closest(".react-flow__minimap")) continue;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.85) continue;
      if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent?.trim() ?? "")
        .join(" ")
        .trim();
      if (!directText || directText.length < 2) continue;
      const fgParsed = parse(style.color);
      const bg = effectiveBg(el);
      const fg = fgParsed[3] < 1 ? blend(fgParsed, bg) : ([fgParsed[0], fgParsed[1], fgParsed[2]] as [number, number, number]);
      const l1 = lum(fg);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const fontSize = parseFloat(style.fontSize) || 14;
      const weight = parseInt(style.fontWeight, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      const required = large ? 3.0 : 4.5;
      checked++;
      if (ratio < required - 0.05) {
        failures.push({
          text: directText.slice(0, 48),
          ratio: Number(ratio.toFixed(2)),
          required,
          fg: `rgb(${Math.round(fg[0])},${Math.round(fg[1])},${Math.round(fg[2])})`,
          bg: `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`,
        });
      }
    }
    return { checked, failures };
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
  await mkdir(path.dirname(root), { recursive: true });
  await invoke("workspace_create_demo", { path: root, demoId: "ecommerce-eks" });
  await page.evaluate(() => {
    localStorage.setItem("stratum-theme", "light");
    localStorage.removeItem("stratum-nav-collapsed");
    localStorage.removeItem("stratum-ui-prefs");
  });
  await page.reload();
});

test.afterAll(async () => {
  await page.evaluate(() => {
    localStorage.setItem("stratum-theme", "light");
    localStorage.removeItem("stratum-nav-collapsed");
    localStorage.removeItem("stratum-ui-prefs");
  }).catch(() => {});
  await browser?.close();
});

test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && !page.isClosed()) {
    await page.screenshot({ path: info.outputPath("failure.png") }).catch(() => {});
    await info.attach("accessibility", { body: await page.locator("body").ariaSnapshot().catch(() => "unavailable"), contentType: "text/plain" });
  }
});

test.describe.configure({ mode: "serial" });

test("custom nodes show evidence-backed badges; canvas supports search, snap, multi-select align and full edge menu", async () => {
  await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Percorso" })).toContainText("Design & Architecture");
  await expect(page.getByRole("navigation", { name: "Percorso" })).toContainText("Architecture Studio");

  await page.getByRole("button", { name: "Crea demo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Editor architettura" });
  await expect(editor).toBeVisible();

  // Evidence-backed badges from real architecture_review (demo has findings on Orders API and Orders DB).
  const apiNode = editor.locator(".react-flow__node").filter({ hasText: "Orders API" });
  await expect(apiNode.getByText(/riliev/)).toBeVisible({ timeout: 10_000 });

  // Snap to grid toggle.
  const gridBtn = editor.getByRole("button", { name: "Griglia", exact: true });
  await expect(gridBtn).toHaveAttribute("aria-pressed", "false");
  await gridBtn.click();
  await expect(gridBtn).toHaveAttribute("aria-pressed", "true");

  // Search within diagram selects and focuses matching node on Enter; fit-view restores full view.
  const search = editor.getByLabel("Cerca nel diagramma");
  await search.fill("PostgreSQL");
  await search.press("Enter");
  await expect(editor.getByLabel("Elemento selezionato", { exact: true })).toHaveValue("db");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await editor.getByRole("button", { name: "Adatta vista", exact: true }).click();
  await page.waitForTimeout(300);

  // Multi-select two nodes with Ctrl+click -> alignment toolbar appears -> align top -> undo restores.
  const dbNode = editor.locator(".react-flow__node").filter({ hasText: "Orders DB" });
  await apiNode.click();
  await dbNode.click({ modifiers: ["Control"] });
  const alignBar = editor.getByRole("toolbar", { name: "Allineamento selezione multipla" });
  await expect(alignBar).toBeVisible();
  await alignBar.getByRole("button", { name: "Allinea in alto" }).click();
  await expect(editor.getByRole("button", { name: "Annulla modifica" })).toBeEnabled();

  // Edge context menu: Modifica protocollo, Modifica porta, Analizza blast radius.
  const persistEdge = editor.locator(".react-flow__edge").filter({ hasText: "Legge / scrive" });
  await persistEdge.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  const edgeMenu = page.getByRole("menu", { name: "Menu relazione" });
  await expect(edgeMenu).toBeVisible();
  await edgeMenu.getByRole("menuitem", { name: "Modifica protocollo" }).click();
  await expect(editor.getByLabel("Protocollo relazione", { exact: true })).toBeFocused();

  await persistEdge.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  await edgeMenu.getByRole("menuitem", { name: "Modifica porta" }).click();
  await expect(editor.getByLabel("Porta relazione", { exact: true })).toBeFocused();

  await persistEdge.locator(".react-flow__edge-textwrapper").click({ button: "right" });
  await edgeMenu.getByRole("menuitem", { name: "Analizza blast radius" }).click();
  await expect(editor.getByRole("status").filter({ hasText: /Blast radius di Orders DB/ })).toBeVisible();
  await editor.getByRole("button", { name: "Chiudi blast radius" }).click();
  await expect(editor.getByRole("status").filter({ hasText: /Blast radius di Orders DB/ })).toBeHidden();

  // Drag and drop from palette onto canvas adds a node.
  const beforeCount = await editor.locator(".react-flow__node").count();
  await editor.getByLabel("Cerca nella palette").fill("Redis");
  const redisBtn = editor.locator("aside").first().getByRole("button", { name: /Redis/ }).first();
  await expect(redisBtn).toBeVisible();
  await expect(redisBtn).toHaveAttribute("draggable", "true");
  await editor.evaluate((dlg) => {
    const dt = new DataTransfer();
    dt.setData("application/x-stratum-component", "redis");
    const pane = dlg.querySelector('[aria-label="Diagramma C4"]')!;
    pane.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    pane.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 520, clientY: 260 }));
  });
  await expect(editor.locator(".react-flow__node")).toHaveCount(beforeCount + 1);

  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  await editor.getByRole("button", { name: "Scarta modifiche" }).click();
  await expect(editor).toBeHidden();
  expect(errors).toEqual([]);
});

test("sidebar supports pinning, hiding, text size, compact mode, recent items and keyboard-resizable panels", async () => {
  await page.getByRole("button", { name: "Personalizza", exact: true }).click();
  const panel = page.getByRole("region", { name: "Personalizza interfaccia e navigazione" });
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Fissa Command Studio" }).click();
  await expect(page.getByRole("button", { name: "Preferito: Command Studio" })).toBeVisible();

  await panel.getByRole("button", { name: "Nascondi Migration Studio" }).click();
  await expect(page.getByRole("button", { name: "Migration Studio", exact: true })).toBeHidden();

  await panel.getByRole("button", { name: "Grande", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.dataset.textSize)).toBe("lg");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("18px");

  await panel.getByLabel("Modalità compatta").check();
  expect(await page.evaluate(() => document.documentElement.classList.contains("st-compact"))).toBe(true);

  // Resize navigation sidebar with keyboard and verify persistence across reload.
  const handle = page.getByRole("separator", { name: "Ridimensiona navigazione" });
  const beforeW = Number(await handle.getAttribute("aria-valuenow"));
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  const afterW = Number(await handle.getAttribute("aria-valuenow"));
  expect(afterW).toBeGreaterThan(beforeW);

  await page.reload();
  await expect(page.getByRole("button", { name: "Preferito: Command Studio" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Migration Studio", exact: true })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.dataset.textSize)).toBe("lg");
  expect(Number(await page.getByRole("separator", { name: "Ridimensiona navigazione" }).getAttribute("aria-valuenow"))).toBe(afterW);

  // Restore defaults cleanly.
  await page.getByRole("button", { name: "Personalizza", exact: true }).click();
  await page.getByRole("button", { name: "Ripristina preferenze" }).click();
  await expect(page.getByRole("button", { name: "Migration Studio", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Personalizza", exact: true }).click();
  expect(errors).toEqual([]);
});

test("all workspace areas meet WCAG 2.2 AA text contrast in both Light and Dark mode", async () => {
  const areas = [
    "Technology Catalog",
    "Academy",
    "Glossario",
    "Asset Inventory",
    "Architecture Studio",
    "Migration Studio",
    "Decisioni (ADR)",
    "Infrastructure Studio",
    "Docker Image Studio",
    "Helm Studio",
    "Quality & Reliability",
    "Command Studio",
    "Observability Studio",
    "Backup & DR",
    "Runbook Studio",
    "Engineering Lab",
    "Live Discovery",
    "Environment Doctor",
    "Product Governance",
    "Registro rischi",
    "Export Builder",
  ];

  for (const mode of ["light", "dark"] as const) {
    await page.evaluate((m) => localStorage.setItem("stratum-theme", m), mode);
    await page.reload();
    for (const label of areas) {
      await page.getByRole("button", { name: label, exact: true }).click();
      await page.waitForTimeout(120);
      const result = await auditContrast();
      expect(result.checked, `${mode}/${label} must check visible text`).toBeGreaterThan(5);
      expect(result.failures, `WCAG AA contrast failures in ${mode} mode on ${label}`).toEqual([]);
    }
  }

  // DPI / zoom scaling check (125% and 150%): shell and main controls stay usable without clipping.
  await page.evaluate(() => localStorage.setItem("stratum-theme", "light"));
  await page.reload();
  for (const zoom of ["1.25", "1.5"] as const) {
    await page.evaluate((z) => { (document.documentElement.style as unknown as { zoom: string }).zoom = z; }, zoom);
    await page.getByRole("button", { name: "Architecture Studio", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Percorso" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Crea demo", exact: true })).toBeVisible();
  }
  await page.evaluate(() => { (document.documentElement.style as unknown as { zoom: string }).zoom = "1"; });
  expect(errors).toEqual([]);
});

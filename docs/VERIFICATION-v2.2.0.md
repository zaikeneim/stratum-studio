# Verification Report — Stratum Studio v2.2.0 (Milestone M1)

Data: 2026-12-17  
Branch: `feature/architecture-canvas-ux`  
Baseline precedente: `v2.1.0` (`7a8bd39`)  
Piano di riferimento: `docs/STRATUM-3.0-MILESTONES.md` (Milestone **M1 — UX & Architecture Foundation**, derivata da SPEC §35 Release 2.1).

---

## 1. Funzionalità implementate (Done)

| WP | Titolo | File principali | Evidenza |
|---|---|---|---|
| **WP-1.1** | Nomi dei nodi visibili e contrasto | `src/index.css`, `src/components/ArchitectureCanvas.tsx` | Contrasto nome/sfondo ≥ 4,5:1 verificato automaticamente in Light e Dark mode (`m1-canvas-nodes.spec.ts`, `m1-ux-accessibility.spec.ts`). |
| **WP-1.2** | Nodo custom con icone operative, badge da evidenze reali e ridimensionamento | `src/components/ArchitectureCanvas.tsx`, `src/lib/architecture.ts`, `src-tauri/src/architecture.rs` | Icone `lucide-react` generiche per tipo operativo/C4 (D-03, AD-023), densità *Compatta/Standard/Dettagliata*, `NodeResizer` (`width` 160–640, `height` 64–480 validati lato Rust ed esclusi dal diff semantico), badge reali da `architecture_review`, relazioni `monitoring`, rischi aperti e SLO collegati. |
| **WP-1.3** | Editing diretto dei nodi sul canvas | `src/components/ArchitectureCanvas.tsx`, `src/components/ArchitectureEditor.tsx`, `src/components/Architecture.tsx`, `src/lib/architecture.ts` | Rinomina inline (doppio clic, `F2`, menu), proprietà (doppio clic altrove), `Canc` su singolo o selezione multipla, `Ctrl+C`/`Ctrl+V`/`Ctrl+D`, selezione multipla (`Ctrl`/`Shift`+clic, `Shift`+trascina) con barra allineamento (6 direzioni) e distribuzione (H/V), drag-and-drop dalla palette, snap alla griglia 20 px, ricerca nel diagramma, *Centra*, *Adatta vista*, menu contestuale (con *Collega componente*, *Centra*, *Mostra blast radius*), undo/redo. |
| **WP-1.4** | Editing completo delle relazioni sul canvas | `src/components/ArchitectureEditor.tsx`, `src/components/ArchitectureCanvas.tsx` | Selezione, evidenziazione, doppio clic, riconnessione per trascinamento, `Canc`, undo/redo, read-only per snapshot; menu contestuale completo con *Modifica relazione*, *Modifica protocollo*, *Modifica porta*, *Inverti direzione ⇄*, *Mostra dipendenza*, *Analizza blast radius*, *Cambia tipo/origine/destinazione*, *Elimina relazione*. |
| **WP-1.5** | Navigazione raggruppata e personalizzazione | `src/components/Sidebar.tsx`, `src/lib/preferences.ts`, `src/components/Ui.tsx`, `src/App.tsx` | 6 gruppi comprimibili con icone (`lucide-react`) e stato persistito; pannello *Personalizza* con preferiti fissabili, nascondi/mostra sezioni, recenti, dimensione testo (*Piccolo/Normale/Grande*), modalità compatta e pannelli laterali ridimensionabili da mouse e tastiera (`ResizeHandle`). |
| **WP-1.6** | Design system semantico e accessibilità WCAG 2.2 AA | `src/index.css`, `src/components/Ui.tsx`, `tests/desktop/m1-ux-accessibility.spec.ts` | Token `--st-*` condivisi in tutta l'UI e nel canvas in Light e Dark mode, `:focus-visible` globale, `prefers-reduced-motion` globale, primitivi comuni (`Breadcrumb`, `EmptyState`, `LoadingState`, `ErrorState`, `ResizeHandle`), audit automatico del contrasto su tutte le 18 aree in entrambi i temi e verifica zoom 125%/150%. |

---

## 2. Parti rinviate o dipendenti da milestone successive

- **WP-1.7 (Gerarchie e contenitori)**, **WP-1.8 (Relazioni semantiche estese e legenda configurabile)** e **WP-1.9 (Command Palette avanzata)**: spostati in **M1.1** come consentito dal criterio di chiusura M1 (`docs/STRATUM-3.0-MILESTONES.md` §5).
- **Gruppo di navigazione *Overview***: nasce con la Dashboard principale in **WP-8.3**.
- **Voci di menu contestuale del nodo verso Knowledge/Docker/Config**: legate a **M2**, **M4** e **M5**.
- **Export SVG/PNG (`diagram.rs`)**: invariato (box 220×100 deterministici) per non alterare l'esportazione esistente ad alto impatto (`architecture_export`, `bundle_export`); il supporto alle dimensioni personalizzate in SVG può essere valutato in M1.1.

---

## 3. Test eseguiti ed evidenze reali

Ambiente di esecuzione: Windows 11, Rust/Cargo + Tauri 2 debug binary (`stratum-studio.exe` v2.2.0), WebView2 reale su CDP `127.0.0.1:9228`, Docker Desktop + kind (`stratum-lab`). Nessun test è stato simulato dove dichiarato reale.

| Controllo | Tipo | Esito | Dettaglio |
|---|---|---|---|
| `npx tsc --noEmit` | Statico TypeScript | **Passato (0)** | Zero errori di tipo |
| `npm test -- --run` | Unit Vitest (`src/`) | **Passato (84/84)** | 16 file di test (`architecture.test.ts`: 17, `preferences.test.ts`: 3, + 14 esistenti) |
| `npm run build` | Bundle Vite | **Passato (0)** | Build frontend pulita |
| `cargo clippy --lib --tests -- -D warnings` | Lint Rust | **Passato (0)** | Zero warning con `-D warnings` |
| `cargo test --lib` | Unit / Integrazione Rust | **Passato (134/134)** | 134 passati, 0 falliti, 6 ignorati (test che richiedono strumenti/credenziali esterne non automatiche) |
| `npm run test:desktop` | E2E desktop reale (Playwright + WebView2 + Docker/kind) | **Passato (69/69)** | Tutte le 18 spec verdi in 8.4 min, inclusi `m1-canvas-nodes.spec.ts` (3/3), `m1-ux-accessibility.spec.ts` (3/3 — 18 aree Light+Dark contrasto WCAG 2.2 AA + zoom 125%/150%), `v21-relations-knowledge.spec.ts` (2/2), `backup-dr.spec.ts` (container PG/Mongo reali), `lab.spec.ts` (kind HTTP 503 + OOMKilled reali), `validation.spec.ts` (Docker Compose reale) |

---

## 4. Limiti noti e rischi residui

- **Build multi-piattaforma**: verificata su Windows 11; macOS e Linux non sono stati eseguiti su macchine reali in questo ciclo (coperti dal workflow GitHub Actions).
- **Drag-and-drop nel test Playwright**: in `m1-ux-accessibility.spec.ts`, l'evento HTML5 `dragover`/`drop` verso il canvas è verificato con `DataTransfer` sintetico sull'istanza reale dell'editor (oltre a verificare `draggable="true"` sui pulsanti della palette), poiché il trascinamento nativo HTML5 su WebView2/CDP non espone sempre il payload `DataTransfer` durante `page.mouse`.
- **Nessuna migrazione distruttiva**: i campi `width`/`height` dei nodi sono opzionali; i workspace v1.x e v2.x si aprono e validano senza alcuna conversione.
- **Sicurezza**: nessuna nuova esecuzione di processi esterni o modifica alla CSP; nessuna credenziale o segreto toccato; validazione delle dimensioni dei nodi eseguita nel backend Rust (`src-tauri/src/architecture.rs`).

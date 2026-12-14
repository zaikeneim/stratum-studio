# Stratum Studio

Engineering & Product Operations: workstation local-first per Technical Product Owner e Production Engineer.
Specifica: [docs/SPEC.md](docs/SPEC.md).

Stato: **v0.3 Asset Inventory**.

- v0.1: workspace su cartella Git, indice SQLite/FTS5, Academy, glossario, Runbook, ricerca globale, import di procedure da YAML/JSON.
- v0.2: editor di procedure e termini con validazione dal vivo, versioni con storico, export PDF A5, booklet A4 e A4 (Typst incorporato, offline).
- v0.3: inventario asset con ownership, evidenze e dipendenze navigabili (impatto transitivo), registro rischi con matrice 5×5, editor a schema per tutti i tipi, import CSV/YAML/JSON e export CSV.

## Requisiti di sviluppo

- Node.js 20+
- Rust stable (`rustup`) con `~/.cargo/bin` nel PATH
- Windows: Visual Studio Build Tools con workload C++ e WebView2 (già presente su Windows 11)

## Comandi

```
npm install
npm run tauri dev        # app desktop in sviluppo
npm test                 # test frontend (Vitest)
cd src-tauri && cargo test   # test backend
npm run tauri build      # installer per l'OS corrente
```

## Struttura

```
docs/SPEC.md              specifica e criteri di accettazione
content/starter/          contenuti iniziali copiati nei nuovi workspace
examples/                 file di esempio per l'import (procedure, inventario CSV, rischi)
src/                      frontend React + TypeScript
src-tauri/src/            backend Rust
  doc.rs                  formato documento e validazione
  index.rs                indice SQLite + FTS5
  workspace.rs            creazione, apertura, scansione del workspace
  import.rs               import YAML/JSON/CSV, export CSV dell'inventario
  edit.rs                 creazione e modifica, versioni, scrittura sicura
  export.rs               export PDF via Typst, imposizione booklet
  lib.rs                  comandi Tauri
```

Anteprima dei PDF senza avviare l'app:

```
cd src-tauri
$env:STRATUM_EXPORT_DIR = "C:\percorso\cartella"; cargo test --lib write_samples -- --ignored
```

## Import del Pocket Runbook

Il PDF non si importa direttamente. Va convertito una volta in YAML secondo SPEC §5 (formato in `examples/procedures.sample.yaml`), poi importato da *Importa procedure…*.

## Inventario

*Asset Inventory → Importa CSV/YAML…* accetta il formato di `examples/inventory.sample.csv` (16 asset dimostrativi): prima riga con i nomi dei campi (SPEC §4.3.1), liste separate da `;`. *Esporta CSV…* produce lo stesso formato, reimportabile. I rischi si importano dal *Registro rischi* (`examples/risks.sample.yaml`).

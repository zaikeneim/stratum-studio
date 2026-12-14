# Stratum Studio

Engineering & Product Operations: workstation local-first per Technical Product Owner e Production Engineer.
Specifica: [docs/SPEC.md](docs/SPEC.md).

Stato: **v0.2 Runbook Studio**.

- v0.1: workspace su cartella Git, indice SQLite/FTS5, Academy, glossario, Runbook, ricerca globale, import di procedure da YAML/JSON.
- v0.2: editor di procedure e termini con validazione dal vivo, versioni con storico, export PDF A5, booklet A4 e A4 (Typst incorporato, offline).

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
examples/                 file di esempio per l'import delle procedure
src/                      frontend React + TypeScript
src-tauri/src/            backend Rust
  doc.rs                  formato documento e validazione
  index.rs                indice SQLite + FTS5
  workspace.rs            creazione, apertura, scansione del workspace
  import.rs               import procedure YAML/JSON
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

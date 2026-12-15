# Architettura obiettivo

Stack invariato (Tauri 2, Rust, React/TypeScript, React Flow, ELK, Monaco, Typst, file Markdown/YAML + SQLite FTS5). Le nuove funzioni si aggiungono come **motori** nel backend Rust, ciascuno un modulo con funzioni pure testabili e comandi Tauri sottili; il frontend resta presentazione e stato di interfaccia.

## Motori

| Motore | Modulo | Dipende da | Stato |
|---|---|---|---|
| Architecture Model | `architecture` | `doc` | esiste (C4); da estendere con tipi di componente e relazioni |
| Discovery | `discovery`, `connectors` | `exec`, `secrets` | esiste |
| Architecture Assessment | `architecture::review` | Model | esiste; regole da estendere |
| Command Generation | `commands` | `doc` (asset) | **v1.1** |
| Configuration Generation | `configs` | Model | da fare |
| Backup Strategy | `backup_strategy` | Model, Command | da fare |
| Validation / Lab Execution | `lab`, `exec` | Command | esiste per kind; da estendere |
| Runbook / Publishing | `export` (+ `publish`) | Command, Model | esiste per PDF; da estendere |
| Knowledge Base | contenuti in `content/` incorporati con `include_dir` | — | esiste |
| Persistence | `workspace`, `index`, `edit` | — | esiste |
| Security & Audit | `exec` audit, `secrets`, sanitizzazione | — | esiste |

Regola: dipendenze solo verso il basso (Persistence ← Model ← motori di generazione ← Publishing). Nessun motore chiama il frontend; nessun motore esegue comandi esterni se non tramite `exec` con allowlist e audit.

## Contenuti dichiarativi versionati

Catalogo comandi, palette dei componenti, template di configurazione, runbook universali e laboratori sono file YAML/Markdown in `content/`, incorporati nel binario e quindi disponibili offline. Ogni file ha `id` stabile e versione; i workspace possono aggiungere definizioni proprie senza sovrascrivere quelle incluse.

## Stati dell'informazione

Un unico vocabolario per l'evidenza, esteso da quello dell'asset: `observed` (rilevato), `declared`, `assumed`, `designed`, `simulated`, `lab-verified`, `prod-verified`, `unknown`. Le funzioni nuove lo usano; i valori esistenti (`detected`, `to-verify`, `lab-tested`…) restano validi e vengono mappati, senza migrare i file.

## Workflow

Discovery → baseline AS-IS (snapshot) → assessment → TO-BE (branch) → strategia e validazione → piano → esecuzione e verifica → nuova baseline solo con approvazione esplicita. Ogni passo produce documenti del workspace referenziati per id, così le fasi successive li riusano.

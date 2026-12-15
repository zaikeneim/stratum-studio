# Scrivere comandi per Command Studio

Il catalogo sta in `content/commands/<tecnologia>.yaml` ed è incluso nell'app alla compilazione. Un test (`cargo test --lib commands`) lo valida: un file non valido fa fallire la build di test, non l'app dell'utente.

```yaml
tech: postgresql
title: PostgreSQL
commands:
  - id: pg-health                 # stabile, unico in tutto il catalogo
    operation: health             # una delle operazioni di SPEC §4.12
    title: Raggiungibilità e ruolo del server
    purpose: ...                  # perché usarlo
    explanation: ...              # cosa fa ogni passo
    risk: read-only               # read-only | reversible | potentially-destructive | destructive
    privileges: ...               # il minimo necessario
    impact: ...
    versions: ...
    prerequisites: [...]
    expected: ...
    interpretation: ...
    errors: [...]
    next: [pg-activity]           # id esistenti
    rollback: ...                 # obbligatorio se risk non è read-only; dire se non esiste
    references:
      - {title: pg_isready, url: 'https://www.postgresql.org/docs/current/app-pg-isready.html'}
    steps:
      - argv: [pg_isready, -h, '{host}', -p, '{port}']
        stdout: '{backup_file}'   # facoltativo, solo output testuale
        note: ...                 # facoltativo
```

Regole:

- **Argomenti, non righe di shell.** Niente pipe, `&&`, redirezioni o sostituzioni: la resa per Bash e PowerShell la fa Stratum.
- **Niente virgolette doppie** negli argomenti: Windows PowerShell 5.1 non le passa integre ai programmi. Per SQL o JavaScript usare apici singoli (raddoppiati in YAML: `''idle''`).
- **Solo parametri dell'elenco** in `src-tauri/src/commands.rs` (`PARAMS`). Un parametro nuovo va aggiunto lì, in `src/lib/commands.ts` (`PARAM_LABEL`) e, se si ricava dall'inventario, in `from_asset`.
- **Mai credenziali.** Usare il prompt dello strumento o le sue variabili d'ambiente e dirlo nei prerequisiti.
- **Fonti ufficiali** `https`, versione applicabile in `versions`. Scrivere procedure originali e sintetiche, non copiare la documentazione.
- Nei valori YAML che contengono `: ` usare apici singoli.

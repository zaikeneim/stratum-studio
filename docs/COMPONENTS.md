# Aggiungere componenti alla palette

La palette sta in `content/components/<n>-<categoria>.yaml` ed è inclusa nell'app alla compilazione. `cargo test --lib palette` la valida.

```yaml
category: data            # unico
title: Data & Messaging
version: 1                # aumentarlo quando una modifica cambia il significato di un componente
components:
  - id: postgresql-primary          # stabile: i diagrammi salvano questo id
    title: PostgreSQL primary
    element_type: container         # system | container | component (default; l'editor si adatta al livello C4)
    asset_type: database            # tipo operativo: attiva le regole di review (backup, ridondanza…)
    technology: PostgreSQL
    commands: [postgresql]          # tecnologie di Command Studio
    properties:
      - {key: port, label: Porta, type: number, min: 1, max: 65535}
      - {key: wal_archiving, label: WAL archiving, type: bool}
      - {key: backup_tool, label: Strumento di backup, type: enum, options: [pg_dump, pgbackrest]}
```

Regole:

- `key` in minuscolo con `_`; `type` fra `text`, `number`, `bool`, `enum`; `options` solo e sempre per `enum`; `min`/`max` solo per `number`.
- Liste di proprietà condivise: ancore YAML (`properties: &pg [...]`, poi `properties: *pg`).
- **Nessuna proprietà per segreti**: password, token, chiavi non sono proprietà. Per un Secret si registra solo come è gestito.
- Rimuovere o rinominare un componente o una proprietà rende non validi i diagrammi che li usano: preferire l'aggiunta e aumentare `version`.
- Nei valori in stile flow (`{...}`, `[...]`) mettere tra apici il testo che contiene virgole o `: `.

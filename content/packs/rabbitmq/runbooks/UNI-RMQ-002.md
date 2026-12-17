---
id: "UNI-RMQ-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Export e import delle definizioni RabbitMQ"
domain: "rabbitmq/backup"
category: "backup"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["RabbitMQ 3.12+"]
tech: ["rabbitmq"]
tags: ["definitions", "backup", "topologia"]
permissions: ["Tag administrator per export e import completi"]
prerequisites: ["Il file esportato contiene gli hash delle password degli utenti: trattarlo come materiale sensibile"]
rollback: "Re-importare il file di definizioni esportato prima della modifica. L'import aggiunge e aggiorna, non elimina oggetti in più."
sources: [{"title": "RabbitMQ docs — Schema Definition Export and Import", "url": "https://www.rabbitmq.com/docs/definitions"}, {"title": "RabbitMQ docs — Backup and Restore", "url": "https://www.rabbitmq.com/docs/backup"}]
---

## Scopo

Salvare e ripristinare la topologia di RabbitMQ: vhost, utenti, permessi, exchange, code, binding e policy.

## Quando usarla

Prima di modifiche alla topologia, migrazione a un nuovo cluster, ricostruzione dopo un disastro. Le definizioni non contengono i messaggi.

## Checklist preliminare

- [ ] Destinazione del file protetta (contiene hash di password).
- [ ] Versione di RabbitMQ compatibile tra origine e destinazione.

## Procedura

1. Export.

```
rabbitmqctl export_definitions /percorso/protetto/definitions-$(date +%F).json
```

2. Verifica del contenuto senza stampare gli utenti.

```
jq '{vhosts: (.vhosts|length), queues: (.queues|length), exchanges: (.exchanges|length), bindings: (.bindings|length), policies: (.policies|length)}' definitions-<data>.json
```

3. Import su cluster di destinazione.

```
rabbitmqctl import_definitions /percorso/protetto/definitions-<data>.json
```

## Output atteso e interpretazione

- Il conteggio di code, exchange e binding corrisponde all'origine.
- L'import è idempotente: oggetti già presenti vengono aggiornati.

## Errori frequenti

- Considerare le definizioni un backup dei messaggi.
- Lasciare il file di export in un repository o in un ticket.
- Importare su un cluster con code di tipo diverso dallo stesso nome: l'import fallisce.

## Verifiche finali e criteri di successo

- [ ] Conteggi coerenti tra origine e destinazione.
- [ ] Applicazioni connesse e consumer attivi dopo l'import.

## Rollback

Re-importare l'export precedente; eliminare a mano gli oggetti aggiunti per errore.

## Escalation

Platform team per incompatibilità di versione o feature flag.

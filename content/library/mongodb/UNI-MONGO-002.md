---
id: "UNI-MONGO-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Backup e restore logico di un replica set MongoDB"
domain: "mongodb/backup"
category: "backup"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["MongoDB 6.0+", "MongoDB Database Tools 100.x"]
tech: ["mongodb"]
tags: ["mongodump", "mongorestore", "oplog"]
permissions: ["Ruolo backup per mongodump", "Ruolo restore sull'istanza di destinazione per mongorestore"]
prerequisites: ["Topologia replica set: questa procedura non vale per cluster sharded", "Istanza di destinazione isolata per il restore di prova"]
rollback: "Il restore su istanza isolata si annulla eliminando i database ripristinati. Non eseguire mongorestore --drop su produzione senza una change approvata."
sources: [{"title": "MongoDB docs — mongodump", "url": "https://www.mongodb.com/docs/database-tools/mongodump/"}, {"title": "MongoDB docs — mongorestore", "url": "https://www.mongodb.com/docs/database-tools/mongorestore/"}, {"title": "MongoDB docs — Backup Methods", "url": "https://www.mongodb.com/docs/manual/core/backups/"}]
---

## Scopo

Salvare un replica set MongoDB con un punto di consistenza definito e verificarne il ripristino.

## Quando usarla

Database di dimensioni contenute, copie per test, migrazioni. Per grandi volumi o cluster sharded servono snapshot coordinati o strumenti dedicati.

## Checklist preliminare

- [ ] Topologia verificata: replica set, non sharded.
- [ ] Spazio disco sufficiente.
- [ ] Lettura da un secondary per non caricare il primary (`readPreference=secondary`).

## Procedura

1. Dump di tutte le istanze con l'oplog, per un punto di consistenza unico.

```
mongodump --uri "mongodb://<host1>,<host2>,<host3>/?replicaSet=<rs>&readPreference=secondary" -u <utente> --authenticationDatabase admin --oplog --gzip --out dump-$(date +%F)
```

2. Restore di prova su istanza isolata, riapplicando l'oplog.

```
mongorestore --uri "mongodb://<host-isolato>:27017" -u <utente> --authenticationDatabase admin --oplogReplay --gzip dump-<data>
```

3. Verifica dei conteggi delle collezioni critiche.

```
mongosh "mongodb://<host-isolato>:27017/<db>" -u <utente> --authenticationDatabase admin --eval 'db.getCollectionNames().map(c => [c, db.getCollection(c).countDocuments()])'
```

## Output atteso e interpretazione

- `--oplog` registra le scritture avvenute durante il dump: con `--oplogReplay` il restore è consistente al termine del dump.
- `--oplog` funziona solo per dump completi dell'istanza, non per singolo database.
- Indici ricreati da mongorestore: su collezioni grandi è la parte più lenta.

## Errori frequenti

- Usare mongodump su un cluster sharded aspettandosi consistenza tra shard.
- Dimenticare `--oplog` e ottenere un backup non consistente se il database è in scrittura.
- Eseguire il restore sull'istanza sbagliata.

## Verifiche finali e criteri di successo

- [ ] Dump completato senza errori.
- [ ] Restore di prova riuscito con conteggi coerenti.
- [ ] Durata di dump e restore registrate.

## Rollback

Sull'istanza isolata: `db.dropDatabase()` sui database ripristinati.

## Escalation

DBA per cluster sharded, dataset oltre le centinaia di GB o restore fallito.

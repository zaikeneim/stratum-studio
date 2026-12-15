---
id: "UNI-MONGO-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Stato di un replica set MongoDB e replication lag"
domain: "mongodb/replication"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["MongoDB 6.0+", "mongosh"]
tech: ["mongodb"]
tags: ["replica set", "lag", "oplog"]
permissions: ["Ruolo clusterMonitor sul database admin"]
prerequisites: ["Stringa di connessione al replica set senza password in chiaro (mongosh chiede la password se omessa)"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "MongoDB docs — rs.status()", "url": "https://www.mongodb.com/docs/manual/reference/method/rs.status/"}, {"title": "MongoDB docs — Troubleshoot Replica Sets", "url": "https://www.mongodb.com/docs/manual/tutorial/troubleshoot-replica-sets/"}]
---

## Scopo

Verificare che il replica set abbia un primary, che i secondary siano allineati e che la finestra dell'oplog basti a recuperare un membro fermo.

## Quando usarla

Allarmi di lag, failover inattesi, letture obsolete dai secondary, prima di una manutenzione su un membro.

## Checklist preliminare

- [ ] Elenco dei membri attesi e loro ruolo (primary, secondary, arbiter, hidden).

## Procedura

1. Stato dei membri.

```
mongosh "mongodb://<host1>,<host2>,<host3>/?replicaSet=<rs>" -u <utente> --authenticationDatabase admin --eval 'rs.status().members.map(m => ({name: m.name, state: m.stateStr, health: m.health, optime: m.optimeDate}))'
```

2. Lag dei secondary rispetto al primary.

```
mongosh "<uri>" -u <utente> --authenticationDatabase admin --eval 'rs.printSecondaryReplicationInfo()'
```

3. Finestra dell'oplog.

```
mongosh "<uri>" -u <utente> --authenticationDatabase admin --eval 'rs.printReplicationInfo()'
```

## Output atteso e interpretazione

- Esattamente un `PRIMARY`, gli altri `SECONDARY` (o `ARBITER`) con `health: 1`.
- Lag di pochi secondi: normale. Lag crescente: il secondary non tiene il passo (disco, rete, indici mancanti).
- `log length start to end`: ore di oplog disponibili. Un membro fermo più a lungo di questa finestra richiede un initial sync.

## Errori frequenti

- Leggere `rs.conf()` (configurazione) al posto di `rs.status()` (stato).
- Ignorare un membro in `RECOVERING` o `STARTUP2`: non vota come gli altri e riduce la tolleranza ai guasti.
- Numero pari di membri votanti senza arbiter.

## Verifiche finali e criteri di successo

- [ ] Un solo primary.
- [ ] Lag dei secondary entro la soglia definita (es. < 10 s).
- [ ] Finestra dell'oplog superiore alla durata massima prevista di una manutenzione.

## Rollback

Diagnostica senza modifiche.

## Escalation

DBA se manca il primary o se un membro resta fuori finestra di oplog; platform team per problemi di disco o rete dei nodi.

---
id: mongo-backup-restore
kind: lesson
title: "Backup e restore di MongoDB: dump con oplog, snapshot, PITR e prove di restore"
track: track-mongodb
order: 3
level: avanzato
skill_level: L3
diataxis: disaster-recovery
tech: [mongodb, backup]
tags: [backup, restore, mongodump, oplog-window, pitr, disaster-recovery]
prerequisites: [mongo-replica-set-concerns]
links: [term-oplog, term-mongo-mongodump, term-mongo-pitr, term-rpo-rto, UNI-MONGO-002]
objectives:
  - "Scegliere il metodo di backup in base a dimensione, topologia, RPO e RTO"
  - "Ottenere un dump consistente di un replica set"
  - "Dimostrare il restore con una prova misurata e verificata"
compatible_versions:
  - "MongoDB 6.0, 7.0 e 8.0; MongoDB Database Tools 100.x"
quiz:
  - question: "Perché si usa mongodump --oplog su un replica set?"
    options:
      - "Per comprimere il dump"
      - "Per includere le scritture avvenute durante il dump e ottenere, con mongorestore --oplogReplay, uno stato consistente a fine dump"
      - "Per fare il dump solo dell'oplog"
      - "Per evitare l'autenticazione"
    answer: 1
    explanation: "Il dump legge le collection in momenti diversi. Con --oplog registra anche le operazioni avvenute nel frattempo; riapplicandole al restore il risultato è consistente all'istante di fine dump. L'opzione vale per un dump completo di un replica set."
  - question: "Su un cluster sharded di 2 TB, mongodump è il metodo di backup adatto?"
    options:
      - "Sì, è sempre il metodo consigliato"
      - "No: su un cluster sharded non garantisce consistenza fra shard ed è lento su grandi volumi; si usano snapshot coordinati o strumenti di backup gestiti"
      - "Sì, ma solo con --gzip"
      - "Sì, se si esegue su un secondary"
    answer: 1
    explanation: "La documentazione indica mongodump per deployment piccoli. Per cluster sharded e grandi volumi servono snapshot coordinati del file system con il bilanciatore fermo, o servizi come Atlas Backup o Ops Manager."
  - question: "Il backup notturno risulta sempre completato con successo. Cosa dimostra che il restore funziona?"
    options:
      - "Il codice di uscita 0 di mongodump"
      - "La dimensione del file di backup"
      - "Una prova di restore in un ambiente isolato, con tempo misurato e verifica dei dati rispetto all'origine"
      - "La presenza del file nel bucket"
    answer: 2
    explanation: "Solo un restore provato dimostra che il backup è utilizzabile e quanto tempo richiede (RTO). La verifica confronta conteggi e documenti campione con l'origine."
sources:
  - title: "MongoDB docs — Backup Methods for a Self-Managed Deployment"
    url: https://www.mongodb.com/docs/manual/core/backups/
  - title: "MongoDB Database Tools — mongodump"
    url: https://www.mongodb.com/docs/database-tools/mongodump/
  - title: "MongoDB Database Tools — mongorestore"
    url: https://www.mongodb.com/docs/database-tools/mongorestore/
  - title: "MongoDB docs — Replica Set Oplog"
    url: https://www.mongodb.com/docs/manual/core/replica-set-oplog/
  - title: "MongoDB docs — Back Up a Self-Managed Sharded Cluster with File System Snapshots"
    url: https://www.mongodb.com/docs/manual/tutorial/backup-sharded-cluster-with-filesystem-snapshots/
last_reviewed: 2026-12-17
---

## Concetti

- **Backup logico** (`mongodump`): esporta i documenti in BSON. Semplice e portabile, lento su grandi volumi; gli indici vengono ricostruiti al restore.
- **Backup fisico**: snapshot del file system o del volume con i file di dati. Veloce su grandi volumi; richiede journaling sullo stesso volume o il blocco delle scritture.
- **Finestra dell'oplog**: il periodo coperto dall'oplog. Un secondary fermo più a lungo di questa finestra deve risincronizzarsi da zero.
- **PITR** (point-in-time recovery): ripristino a un istante preciso, combinando un backup completo con l'oplog successivo.
- **RPO e RTO**: quanta perdita di dati e quanto tempo di ripristino sono accettabili.

## Come funziona

`mongodump` legge le collection una alla volta: senza accorgimenti il risultato mescola istanti diversi. Con `--oplog` (solo per un dump completo di un replica set) il dump registra le operazioni avvenute nel frattempo, e `mongorestore --oplogReplay` le riapplica.

Il dump si esegue di norma su un secondary nascosto o con priorità 0, per non caricare il primary. Su cluster sharded `mongodump` non garantisce la consistenza fra shard: servono snapshot coordinati con il bilanciatore fermo o un servizio di backup gestito.

La PITR richiede di conservare l'oplog continuo fra un backup e il successivo; la finestra dell'oplog dipende dalla sua dimensione e dal volume di scritture, quindi va misurata e confrontata con l'RPO.

Un backup non provato non è un backup: la prova di restore misura l'RTO e verifica i dati.

## Diagramma

```
domenica 02:00 snapshot/dump completo ─┐
oplog continuo ────────────────────────┼── PITR a martedì 14:31:59
                                       │   (prima di una cancellazione errata alle 14:32)
prova di restore mensile: ambiente isolato -> tempo misurato -> verifica conteggi e campioni
```

## Esempio

Dump consistente da un secondary, con le credenziali lette da un file di configurazione protetto e non scritte nel comando:

```
mongodump --config /etc/mongo-backup/uri.yaml --readPreference=secondary \
  --oplog --gzip --archive=/backup/orders-2026-12-17.archive
```

Restore in un ambiente isolato di prova:

```
mongorestore --config /etc/mongo-restore-test/uri.yaml \
  --oplogReplay --gzip --archive=/backup/orders-2026-12-17.archive
```

Il file `uri.yaml` contiene la stringa di connessione con le credenziali, ha permessi ristretti e non entra in Git né nei report. Il restore verso un ambiente diverso da quello di prova è una procedura approvata (runbook UNI-MONGO-002).

## Comandi

Verifiche in sola lettura:

```
rs.printReplicationInfo()
db.getSiblingDB("local").oplog.rs.stats().maxSize
db.orders.countDocuments({})
db.orders.find().sort({ _id: -1 }).limit(1)
```

`rs.printReplicationInfo()` mostra la finestra dell'oplog in ore, da confrontare con il tempo massimo di fermo previsto per un secondary e con l'RPO.

## Errori comuni

- Dump senza `--oplog` di un replica set con scritture attive.
- Credenziali nel comando, nella cronologia della shell o nei log della pipeline.
- `mongodump` come unico metodo per cluster sharded o di molti terabyte.
- Backup nello stesso account e regione dei dati, senza copia isolata.
- Nessuna prova di restore, quindi RTO sconosciuto.
- Finestra dell'oplog più corta di un fermo di manutenzione.

## Caso realistico

Un job di manutenzione cancella per errore i documenti di un tenant alle 14:32. Il backup completo è della notte; l'oplog conservato copre l'intervallo. Il team ripristina il backup in un ambiente isolato, riapplica l'oplog fino a un istante prima della cancellazione, verifica conteggi e documenti campione ed esporta solo i documenti del tenant, reimportandoli in produzione con una procedura approvata. Il tempo misurato (3 ore) diventa l'RTO documentato; l'allarme sulla finestra dell'oplog entra nelle verifiche giornaliere.

## Esercitazione

1. In laboratorio genera scritture continue e fai un dump con e senza `--oplog`; ripristina entrambi e confronta la consistenza.
2. Misura la finestra dell'oplog con `rs.printReplicationInfo()` e stima per quante ore di scritture basta.
3. Esegui una prova di restore completa, misurane il tempo e scrivi la verifica dei dati.

## Criteri di successo

- Il restore produce uno stato consistente all'istante di fine dump.
- RTO misurato e documentato; verifica dei dati registrata.
- Nessuna credenziale compare in comandi, log o report.

## Autovalutazione

1. Perché `--oplog` richiede un dump completo di un replica set?
2. Cosa limita la PITR?
3. Perché un backup riuscito non prova che il restore funzioni?

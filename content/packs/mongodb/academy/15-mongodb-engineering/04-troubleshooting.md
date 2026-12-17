---
id: mongo-troubleshooting
kind: lesson
title: "Troubleshooting MongoDB: replication lag, operazioni lente, connessioni e memoria"
track: track-mongodb
order: 4
level: avanzato
skill_level: L3
diataxis: troubleshooting
tech: [mongodb]
tags: [troubleshooting, replication-lag, slow-queries, connections, wiredtiger, observability]
prerequisites: [mongo-replica-set-concerns, mongo-modeling-indexes]
links: [term-oplog, term-mongo-explain-plan, term-mongo-wiredtiger-cache, UNI-MONGO-001]
objectives:
  - "Diagnosticare il replication lag e distinguerne le cause"
  - "Trovare le operazioni lente o bloccanti senza interrompere il servizio"
  - "Leggere i segnali di saturazione di connessioni e cache"
compatible_versions:
  - "MongoDB 6.0, 7.0 e 8.0 (mongosh)"
quiz:
  - question: "Un secondary ha 20 minuti di lag e la finestra dell'oplog è di 2 ore. Qual è il rischio se il lag continua a crescere?"
    options:
      - "Nessuno, il secondary recupera sempre"
      - "Se il lag supera la finestra dell'oplog il secondary non trova più le operazioni da applicare e deve risincronizzarsi da zero"
      - "Il primary si dimette subito"
      - "I dati del primary vengono cancellati"
    answer: 1
    explanation: "L'oplog è una collection a dimensione limitata: le operazioni più vecchie vengono sovrascritte. Un secondary che resta indietro oltre la finestra va in stato non recuperabile e richiede una sincronizzazione iniziale completa."
  - question: "Il servizio rallenta e db.currentOp mostra un'operazione che dura da 40 minuti. Qual è il primo passo corretto?"
    options:
      - "db.killOp sull'operazione senza verificarla"
      - "Riavviare il primary"
      - "Identificare cosa è l'operazione (client, namespace, piano) e valutarne l'impatto prima di decidere se interromperla con approvazione"
      - "Aumentare il numero di connessioni"
    answer: 2
    explanation: "Un'operazione lunga può essere una creazione di indice, una migrazione o un job legittimo. Interromperla può lasciare lavoro a metà: prima si raccolgono le evidenze, poi si decide."
sources:
  - title: "MongoDB docs — Troubleshoot Replica Sets"
    url: https://www.mongodb.com/docs/manual/tutorial/troubleshoot-replica-sets/
  - title: "MongoDB docs — db.currentOp()"
    url: https://www.mongodb.com/docs/manual/reference/method/db.currentOp/
  - title: "MongoDB docs — serverStatus"
    url: https://www.mongodb.com/docs/manual/reference/command/serverStatus/
  - title: "MongoDB docs — WiredTiger Storage Engine"
    url: https://www.mongodb.com/docs/manual/core/wiredtiger/
  - title: "MongoDB docs — Monitoring for MongoDB"
    url: https://www.mongodb.com/docs/manual/administration/monitoring/
last_reviewed: 2026-12-17
---

## Concetti

- **Replication lag**: ritardo di un secondary rispetto al primary, misurato sull'ultima operazione applicata.
- **Operazioni in corso**: `db.currentOp()` mostra query, scritture, creazioni di indice e migrazioni con durata, client e piano.
- **Cache WiredTiger**: la memoria in cui il motore tiene dati e indici in uso (di default circa il 50% della RAM meno 1 GB). Una cache satura con molte pagine modificate rallenta letture e scritture.
- **Connessioni**: ogni connessione consuma memoria sul server; i pool dei driver ne aprono molte se configurati male.

## Come funziona

Il lag cresce quando il secondary applica le operazioni più lentamente di quanto il primary le produca: disco o CPU insufficienti sul secondary, rete lenta, operazioni pesanti (aggiornamenti massivi, creazione di indici), o letture pesanti dirottate sul secondary. Se il lag supera la finestra dell'oplog il secondary non può più recuperare.

Le operazioni lente si trovano con `currentOp` (in corso), nel log (`Slow query`) e con il profiler. La causa tipica è una query senza indice adatto; un'operazione molto lunga può tenere risorse e rallentare le altre.

Le connessioni si saturano quando molti processi applicativi hanno pool grandi, o quando un errore fa riaprire connessioni in ciclo. `serverStatus().connections` mostra connessioni attuali, disponibili e create in totale.

## Diagramma

```
sintomo
 ├─ lag crescente      -> lag per membro · finestra oplog · disco/CPU del secondary · scritture massive
 ├─ latenza applicativa -> currentOp (secs_running) · log Slow query · explain
 ├─ errori di connessione -> connections.current/available · pool dei driver · riconnessioni in ciclo
 └─ tutto lento        -> cache WiredTiger · disco · page faults
azioni (killOp, stepDown, resync) solo dopo le evidenze e con approvazione
```

## Esempio

```
rs.printSecondaryReplicationInfo()
rs.printReplicationInfo()
db.currentOp({ active: true, secs_running: { $gt: 30 } })
db.serverStatus().connections
db.serverStatus().wiredTiger.cache["bytes currently in the cache"]
db.serverStatus().wiredTiger.cache["tracked dirty bytes in the cache"]
```

Interpretazione: lag di 20 minuti su un solo secondary e finestra dell'oplog di 2 ore; `currentOp` sul secondary mostra l'applicazione di un aggiornamento massivo lanciato da un job di manutenzione. La causa è il job, non la rete.

## Comandi

```
rs.status()
rs.printSecondaryReplicationInfo()
db.currentOp({ active: true })
db.serverStatus()
db.adminCommand({ getLog: "global" })
db.orders.find({ status: "paid" }).explain("executionStats")
```

`db.killOp()`, `rs.stepDown()` e la risincronizzazione di un membro modificano lo stato del sistema: sono passi di una procedura approvata (runbook UNI-MONGO-001), non tentativi.

## Errori comuni

- Interrompere operazioni senza sapere cosa sono.
- Risincronizzare un secondary in lag senza capire la causa, che si ripresenterà.
- Pool di connessioni dimensionati per singolo processo senza considerare il numero di processi.
- Letture analitiche pesanti sui secondary che devono anche garantire il failover.
- Considerare il lag solo in secondi senza confrontarlo con la finestra dell'oplog.

## Caso realistico

Alle 3 di notte scatta l'allarme di lag su un secondary: 45 minuti e in crescita. La finestra dell'oplog è di 6 ore, quindi non c'è urgenza di risincronizzazione. `currentOp` sul primary mostra un `updateMany` su 80 milioni di documenti lanciato da un job batch senza limiti di velocità; il secondary, con dischi meno performanti, non riesce a seguire. Il job viene sospeso con l'approvazione del proprietario, il lag rientra in 40 minuti e il job viene riscritto per aggiornare a lotti con pause. Il secondary con dischi diversi viene allineato agli altri.

## Esercitazione

1. In laboratorio genera un aggiornamento massivo e osserva il lag con `rs.printSecondaryReplicationInfo()`.
2. Trova l'operazione con `currentOp` e annota client, namespace e durata.
3. Riduci l'oplog in laboratorio e prova a far superare la finestra a un secondary fermo: osserva lo stato risultante.

## Criteri di successo

- Ogni causa individuata è confermata da un'evidenza.
- Nessuna operazione interrotta o membro risincronizzato senza una motivazione scritta.
- Sai stimare quanto tempo rimane prima che un secondary in lag diventi non recuperabile.

## Autovalutazione

1. Quali cause di lag dipendono dal secondary e quali dal primary?
2. Perché la finestra dell'oplog è il riferimento per valutare l'urgenza?
3. Come distingui una query lenta per mancanza di indice da una lenta per saturazione della cache?

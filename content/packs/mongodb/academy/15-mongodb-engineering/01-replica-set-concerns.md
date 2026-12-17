---
id: mongo-replica-set-concerns
kind: lesson
title: "Replica set, elezioni, write concern e read preference"
track: track-mongodb
order: 1
level: base
skill_level: L1
diataxis: explanation
tech: [mongodb]
tags: [replica-set, election, write-concern, read-concern, read-preference, rollback, high-availability]
links: [term-replica-set, term-oplog, term-quorum, term-mongo-election, term-mongo-write-concern, term-mongo-read-concern, term-mongo-read-preference, term-mongo-rollback]
objectives:
  - "Spiegare come un replica set elegge il primary e cosa succede quando perde la maggioranza"
  - "Scegliere write concern e read concern in base alla durabilità richiesta"
  - "Valutare l'effetto della read preference sulla consistenza delle letture"
compatible_versions:
  - "MongoDB 6.0, 7.0 e 8.0 (mongosh)"
quiz:
  - question: "Un replica set di 3 membri perde la rete verso 2 nodi e il primary resta isolato. Cosa succede?"
    options:
      - "Il primary continua ad accettare scritture finché la rete torna"
      - "Il primary isolato si dimette perché non vede la maggioranza; i 2 nodi rimasti eleggono un nuovo primary"
      - "Nessun nodo accetta più scritture fino all'intervento manuale"
      - "Diventano primary tutti e tre"
    answer: 1
    explanation: "Un primary che non vede la maggioranza dei membri votanti si dimette (step down). La parte con la maggioranza elegge un nuovo primary. Le scritture accettate dal vecchio primary e non replicate sulla maggioranza vengono annullate al suo rientro (rollback)."
  - question: "Con quale write concern una scrittura confermata non può essere annullata da un rollback dopo un failover?"
    options:
      - "w: 0"
      - "w: 1"
      - "w: majority"
      - "Qualunque, se journaling è attivo"
    answer: 2
    explanation: "Con w: majority la scrittura è confermata solo quando è sulla maggioranza dei membri votanti: qualunque nuovo primary eletto la possiede. Con w: 1 è confermata dal solo primary e può andare persa. Da MongoDB 5.0 il default implicito è majority per la maggior parte delle configurazioni."
  - question: "Un'applicazione legge da secondary per ridurre il carico e talvolta non vede un ordine appena creato. Perché?"
    options:
      - "Perché i secondary non contengono tutte le collection"
      - "Perché la replica è asincrona: un secondary può essere indietro rispetto al primary"
      - "Perché il write concern era majority"
      - "Perché le letture da secondary sono cifrate"
    answer: 1
    explanation: "I secondary applicano l'oplog con un ritardo. Letture che devono vedere le proprie scritture vanno sul primary o usano sessioni causalmente consistenti con read e write concern majority."
sources:
  - title: "MongoDB docs — Replication"
    url: https://www.mongodb.com/docs/manual/replication/
  - title: "MongoDB docs — Replica Set Elections"
    url: https://www.mongodb.com/docs/manual/core/replica-set-elections/
  - title: "MongoDB docs — Write Concern"
    url: https://www.mongodb.com/docs/manual/reference/write-concern/
  - title: "MongoDB docs — Read Concern"
    url: https://www.mongodb.com/docs/manual/reference/read-concern/
  - title: "MongoDB docs — Read Preference"
    url: https://www.mongodb.com/docs/manual/core/read-preference/
  - title: "MongoDB docs — Rollbacks During Replica Set Failover"
    url: https://www.mongodb.com/docs/manual/core/replica-set-rollbacks/
last_reviewed: 2026-12-17
---

## Concetti

- **Replica set**: un gruppo di processi `mongod` con gli stessi dati. Un solo **primary** accetta le scritture; i **secondary** replicano dall'oplog. Massimo 50 membri, di cui al massimo 7 votanti.
- **Elezione**: quando il primary non è raggiungibile (timeout predefinito 10 secondi), i membri votanti eleggono un nuovo primary. Serve la maggioranza dei voti.
- **Write concern**: quante conferme servono prima che una scrittura risulti riuscita (`w: 1`, `w: "majority"`, con o senza journal).
- **Read concern**: quale garanzia di consistenza ha una lettura (`local`, `majority`, `linearizable`, `snapshot`).
- **Read preference**: da quale membro leggere (`primary`, `primaryPreferred`, `secondary`, `secondaryPreferred`, `nearest`).

## Come funziona

Il primary scrive l'operazione nell'oplog; i secondary la copiano e la riapplicano. La replica è asincrona: in ogni istante un secondary può essere indietro (replication lag).

Se il primary perde il contatto con la maggioranza si dimette, e la parte che ha la maggioranza elegge un nuovo primary. Questo evita due primary contemporanei, ma ha una conseguenza: le scritture accettate dal vecchio primary e non ancora replicate sulla maggioranza vengono annullate quando torna nel gruppo (**rollback**) e salvate in file a parte per un'analisi manuale. Con `w: "majority"` una scrittura confermata è già sulla maggioranza e sopravvive a qualsiasi elezione.

La stessa logica vale per le letture: `readConcern: "majority"` restituisce solo dati confermati dalla maggioranza, che non possono sparire con un rollback. Leggere da un secondary riduce il carico del primary ma può restituire dati vecchi.

Con un numero pari di membri un **arbiter** può dare il voto mancante, ma non contiene dati: con un arbiter e un nodo dati fuori uso, `w: "majority"` può non essere soddisfacibile. Si preferiscono tre nodi dati.

## Diagramma

```
client ──write w:majority──> PRIMARY ──oplog──> SECONDARY A   (conferma)
                                   └──oplog──> SECONDARY B
conferma al client quando 2 membri su 3 hanno la scrittura

partizione: [PRIMARY] | [A, B]
  PRIMARY senza maggioranza -> step down
  A, B (maggioranza)        -> eleggono un nuovo primary
  scritture w:1 non replicate sul vecchio primary -> rollback al rientro
```

## Esempio

Configurazione di un servizio ordini, nella stringa di connessione del driver (le credenziali arrivano dal secret manager, non dalla stringa salvata nel repository):

```
mongodb://db-0.db,db-1.db,db-2.db/orders?replicaSet=rs0&w=majority&readConcernLevel=majority&readPreference=primary&retryWrites=true
```

Per una dashboard di reportistica che tollera dati vecchi di qualche secondo si può usare `readPreference=secondaryPreferred` con `maxStalenessSeconds=90`, in un client separato.

## Comandi

```
mongosh "mongodb://db-0.db,db-1.db,db-2.db/?replicaSet=rs0" --username ops --authenticationDatabase admin
rs.status()
rs.conf()
rs.printSecondaryReplicationInfo()
db.adminCommand({ getDefaultRWConcern: 1 })
db.hello()
```

`mongosh` chiede la password in modo interattivo: non va scritta nel comando. `rs.stepDown()` e `rs.reconfig()` cambiano il replica set e si eseguono solo in una procedura approvata.

## Errori comuni

- `w: 1` per dati che non si possono perdere.
- Letture da secondary per flussi che devono vedere subito le proprie scritture.
- Due nodi dati e un arbiter in produzione, considerati equivalenti a tre nodi dati.
- Tutti i membri nella stessa zona di disponibilità.
- Ignorare i file di rollback dopo un failover.

## Caso realistico

Dopo un failover provocato da un problema di rete, alcuni ordini confermati ai clienti non esistono più. Il servizio usava `w: 1`: il vecchio primary aveva accettato le scritture senza replicarle, e al rientro le ha annullate salvandole nella cartella `rollback`. Le azioni: recupero degli ordini dai file di rollback con una verifica manuale, passaggio a `w: "majority"` con `retryWrites`, un allarme sul replication lag e un test di failover programmato in staging.

## Esercitazione

1. In un laboratorio con 3 membri, scrivi con `w: 1` e isola il primary prima che la scrittura venga replicata; osserva il rollback al rientro.
2. Ripeti con `w: "majority"` e verifica che la scrittura sopravviva.
3. Leggi lo stesso documento da un secondary subito dopo la scrittura e misura il ritardo con `rs.printSecondaryReplicationInfo()`.

## Criteri di successo

- Sai spiegare perché una scrittura `w: 1` confermata può sparire.
- La configurazione del servizio usa write e read concern coerenti con la durabilità richiesta.
- Sai indicare quali letture possono andare sui secondary e quali no.

## Autovalutazione

1. Perché un primary senza maggioranza si dimette?
2. Che differenza c'è fra write concern e read concern?
3. Perché tre nodi dati sono preferibili a due nodi dati e un arbiter?

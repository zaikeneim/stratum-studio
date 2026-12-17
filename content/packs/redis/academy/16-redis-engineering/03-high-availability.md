---
id: redis-high-availability
kind: lesson
title: "Alta disponibilità Redis: replica asincrona, Sentinel e Cluster"
track: track-redis
order: 3
level: avanzato
skill_level: L3
diataxis: production-readiness
tech: [redis]
tags: [replication, sentinel, cluster, hash-slot, failover, high-availability]
prerequisites: [redis-persistence]
links: [term-redis-replication, term-redis-sentinel, term-redis-cluster, term-redis-hash-slot, term-failover, term-quorum]
objectives:
  - "Spiegare quali scritture si possono perdere con la replica asincrona"
  - "Scegliere fra Sentinel e Cluster in base a disponibilità e scalabilità"
  - "Progettare le chiavi per le operazioni multi-chiave in Redis Cluster"
compatible_versions:
  - "Redis 7.x; i concetti valgono anche per Valkey 7.2+"
quiz:
  - question: "Con un master e due repliche gestiti da Sentinel, il master va in crash subito dopo aver confermato una scrittura. La scrittura è garantita sul nuovo master?"
    options:
      - "Sì, Sentinel la recupera"
      - "No: la replica è asincrona e la scrittura può non essere arrivata alle repliche"
      - "Sì, se AOF è attivo sulle repliche"
      - "Sì, sempre"
    answer: 1
    explanation: "Il master conferma al client prima di replicare. WAIT riduce il rischio attendendo le conferme delle repliche, ma non rende Redis fortemente consistente."
  - question: "In Redis Cluster un MGET su user:1:profile e user:1:settings fallisce con CROSSSLOT. Come si risolve?"
    options:
      - "Aumentando il numero di shard"
      - "Usando una hash tag comune, per esempio user:{1}:profile e user:{1}:settings, così le chiavi finiscono nello stesso slot"
      - "Disattivando il Cluster"
      - "Usando SELECT 1"
    answer: 1
    explanation: "Le operazioni multi-chiave funzionano solo se tutte le chiavi sono nello stesso hash slot. La parte fra graffe determina lo slot."
  - question: "Quanti processi Sentinel servono, come minimo consigliato, per un failover affidabile?"
    options:
      - "1"
      - "2"
      - "3, su host diversi"
      - "Uno per ogni chiave"
    answer: 2
    explanation: "Con tre Sentinel su host o zone diverse la decisione di failover richiede un quorum e la maggioranza per l'autorizzazione, ed è robusta al guasto di uno di essi."
sources:
  - title: "Redis docs — Redis replication"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/
  - title: "Redis docs — High availability with Redis Sentinel"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/
  - title: "Redis docs — Scale with Redis Cluster"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/
  - title: "Redis docs — Redis cluster specification"
    url: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/
  - title: "Redis docs — WAIT"
    url: https://redis.io/docs/latest/commands/wait/
last_reviewed: 2026-12-17
---

## Concetti

- **Replica**: una o più repliche copiano il master in modo asincrono. Servono per disponibilità e letture.
- **Sentinel**: processi che sorvegliano master e repliche, decidono il failover con un quorum e comunicano ai client il nuovo master.
- **Redis Cluster**: suddivide i dati in 16384 **hash slot** distribuiti fra più master, ciascuno con le sue repliche; il failover è integrato.
- **Hash tag**: la parte di una chiave fra `{}` che determina lo slot, per tenere insieme chiavi correlate.

## Come funziona

Il master risponde al client e poi invia la scrittura alle repliche: in caso di guasto, le ultime scritture possono mancare sul nuovo master. `WAIT numreplicas timeout` fa attendere al client le conferme, riducendo la finestra di perdita, ma non c'è una garanzia di consistenza forte.

Con **Sentinel** i dati stanno tutti su un master: è la scelta per dataset che entrano in un nodo e per alta disponibilità. Servono almeno tre Sentinel su host diversi; i client devono usare il supporto Sentinel del driver per trovare il master corrente.

Con **Cluster** i dati sono divisi fra più master: scalabilità oltre la memoria di un nodo e failover integrato. Vincoli: solo database 0, operazioni multi-chiave e transazioni solo su chiavi dello stesso slot, client compatibili con il Cluster che seguono i redirect `MOVED` e `ASK`.

Una partizione di rete può isolare il master con alcuni client: finché non si accorge di essere isolato continua ad accettare scritture, che vanno perse dopo il failover. `min-replicas-to-write` limita la finestra facendo rifiutare le scritture al master che non vede abbastanza repliche.

## Diagramma

```
Sentinel                             Cluster
 S1  S2  S3   (quorum 2)              slot 0-5460     master A + replica A'
  \  |  /                             slot 5461-10922 master B + replica B'
  master ──async──> replica 1         slot 10923-16383 master C + replica C'
        └─async──> replica 2         user:{1}:profile, user:{1}:settings -> stesso slot
failover: replica promossa, client informati
```

## Esempio

Configurazione Sentinel per un master `sessions`:

```
sentinel monitor sessions 10.0.1.10 6379 2
sentinel down-after-milliseconds sessions 5000
sentinel failover-timeout sessions 60000
sentinel parallel-syncs sessions 1
```

Sul master, per non accettare scritture senza repliche raggiungibili:

```
min-replicas-to-write 1
min-replicas-max-lag 10
```

Le credenziali di autenticazione (`sentinel auth-pass`, `masterauth`) arrivano da un file incluso con permessi ristretti, non dal file versionato.

## Comandi

```
redis-cli --askpass -h sessions-1.internal INFO replication
redis-cli -h sentinel-1.internal -p 26379 SENTINEL masters
redis-cli -h sentinel-1.internal -p 26379 SENTINEL get-master-addr-by-name sessions
redis-cli --askpass -c -h cache-1.internal CLUSTER INFO
redis-cli --askpass -c -h cache-1.internal CLUSTER SHARDS
redis-cli --askpass -c -h cache-1.internal CLUSTER KEYSLOT "user:{1}:profile"
```

`SENTINEL FAILOVER`, `CLUSTER FAILOVER` e il ribilanciamento degli slot cambiano la topologia: sono procedure approvate e provate in staging.

## Errori comuni

- Due soli Sentinel, o tutti sullo stesso host.
- Client configurati con l'indirizzo fisso del master invece che tramite Sentinel.
- Operazioni multi-chiave in Cluster senza hash tag.
- Hash tag troppo generiche che concentrano tutte le chiavi in uno slot.
- Considerare Redis con replica come un database fortemente consistente.

## Caso realistico

Dopo un failover gestito da Sentinel, alcuni carrelli risultano vuoti. Le scritture accettate dal vecchio master negli ultimi secondi non erano state replicate. Il team accetta il rischio per i carrelli (dati ricostruibili), ma sposta i dati di pagamento fuori da Redis, configura `min-replicas-to-write 1` e verifica il comportamento con un test di failover in staging, misurando le scritture perse.

## Esercitazione

1. In laboratorio crea un master, due repliche e tre Sentinel; arresta il master e osserva la promozione.
2. Durante il failover genera scritture continue e conta quelle perse.
3. Crea un Cluster di tre master e prova un `MGET` su chiavi con e senza hash tag.

## Criteri di successo

- Il failover avviene senza modifiche alla configurazione dei client.
- Sai indicare quante scritture si possono perdere e perché.
- Le chiavi correlate condividono lo slot senza concentrare il carico.

## Autovalutazione

1. Perché la replica asincrona può perdere scritture confermate?
2. Quando scegli Cluster invece di Sentinel?
3. Cosa limita `min-replicas-to-write`?

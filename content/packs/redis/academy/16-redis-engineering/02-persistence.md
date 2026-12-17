---
id: redis-persistence
kind: lesson
title: "Persistenza Redis: RDB, AOF, fork e perdita di dati accettabile"
track: track-redis
order: 2
level: intermedio
skill_level: L2
diataxis: explanation
tech: [redis, backup]
tags: [persistence, rdb, aof, fsync, fork, backup, rpo]
prerequisites: [redis-data-structures-caching]
links: [term-redis-rdb, term-redis-aof, term-rpo-rto]
objectives:
  - "Confrontare RDB e AOF per durabilità, tempi di riavvio e costi"
  - "Stimare la perdita di dati possibile con ciascuna configurazione"
  - "Prevedere l'impatto del fork sulla memoria durante snapshot e riscritture"
compatible_versions:
  - "Redis 7.x (AOF multi-part); i concetti valgono anche per Valkey 7.2+"
quiz:
  - question: "Con AOF attivo e appendfsync everysec, quanti dati si possono perdere in caso di crash del server?"
    options:
      - "Nessuno"
      - "Circa l'ultimo secondo di scritture"
      - "Tutto quanto scritto dall'ultimo snapshot RDB"
      - "Le ultime 24 ore"
    answer: 1
    explanation: "Con everysec il file AOF viene sincronizzato su disco una volta al secondo: un crash può perdere circa l'ultimo secondo. always riduce la perdita a costo di prestazioni molto inferiori."
  - question: "Durante BGSAVE la memoria usata dal sistema cresce molto e il kernel termina Redis. Perché?"
    options:
      - "Perché BGSAVE carica tutto il dataset due volte"
      - "Perché il fork usa copy-on-write: con molte scritture durante lo snapshot le pagine modificate vengono duplicate, fino a raddoppiare la memoria nel caso peggiore"
      - "Perché RDB è compresso"
      - "Perché AOF è disattivato"
    answer: 1
    explanation: "Il processo figlio condivide le pagine con il padre finché non vengono modificate. Con un carico di scritture alto molte pagine vengono copiate: serve memoria libera oltre a maxmemory."
sources:
  - title: "Redis docs — Redis persistence"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/
  - title: "Redis docs — BGSAVE"
    url: https://redis.io/docs/latest/commands/bgsave/
  - title: "Redis docs — INFO"
    url: https://redis.io/docs/latest/commands/info/
  - title: "Redis docs — Diagnosing latency issues"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/
last_reviewed: 2026-12-17
---

## Concetti

- **RDB**: snapshot periodico del dataset in un file compatto. Riavvio veloce, ma si perde quanto scritto dopo l'ultimo snapshot.
- **AOF** (append only file): registro di ogni scrittura, riapplicato al riavvio. Durabilità configurabile con `appendfsync` (`always`, `everysec`, `no`).
- **Riscrittura AOF**: compattazione periodica del registro. Da Redis 7 l'AOF è composto da un file base e file incrementali (multi-part).
- **Fork e copy-on-write**: snapshot RDB e riscritture AOF avvengono in un processo figlio, che condivide la memoria con il padre finché le pagine non cambiano.

## Come funziona

Con RDB, la configurazione `save` indica ogni quanto creare uno snapshot (per esempio dopo 60 secondi se almeno 1000 chiavi sono cambiate). Lo snapshot si scrive dal processo figlio; il padre continua a servire i client.

Con AOF ogni scrittura viene accodata al file; con `everysec` il file è sincronizzato una volta al secondo, il compromesso predefinito. Si possono attivare entrambi: al riavvio Redis usa l'AOF, più completo.

Il fork ha due costi. Il primo è la latenza dell'operazione di fork stessa, che cresce con la dimensione del dataset. Il secondo è la memoria: le pagine modificate durante lo snapshot vengono copiate, quindi con scritture intense serve memoria libera oltre a quella del dataset. Un host senza margine può terminare Redis per memoria insufficiente proprio durante uno snapshot.

La persistenza locale non è un backup: i file RDB vanno copiati fuori dall'host, con conservazione e prove di restore.

## Diagramma

```
                RDB                         AOF everysec
perdita max     dall'ultimo snapshot        ~1 secondo
riavvio         veloce                      più lento (replay)
dimensione      compatta                    maggiore, compattata dalle riscritture
fork            a ogni snapshot             a ogni riscrittura

fork: padre ─── continua a servire
        └── figlio scrive il file   (pagine modificate dal padre -> copiate)
```

## Esempio

Configurazione per un'istanza che contiene sessioni e code, con perdita accettabile di circa un secondo:

```
appendonly yes
appendfsync everysec
save 3600 1 300 100 60 10000
aof-use-rdb-preamble yes
```

L'host ha almeno il 30-50% di memoria libera oltre a `maxmemory`, e la copia giornaliera dell'RDB va su uno storage esterno con conservazione di 14 giorni.

## Comandi

```
redis-cli --askpass -h sessions.internal INFO persistence
redis-cli --askpass -h sessions.internal CONFIG GET appendfsync
redis-cli --askpass -h sessions.internal CONFIG GET save
redis-cli --askpass -h sessions.internal LASTSAVE
redis-cli --askpass -h sessions.internal INFO stats
```

In `INFO persistence` contano `rdb_last_bgsave_status`, `aof_last_bgrewrite_status`, `aof_last_write_status` e `rdb_changes_since_last_save`; in `INFO stats`, `latest_fork_usec` dice quanto è durato l'ultimo fork. `BGSAVE` e `BGREWRITEAOF` scrivono su disco e caricano l'host: si eseguono con approvazione.

## Errori comuni

- Credere che RDB da solo protegga da qualunque perdita.
- `appendfsync always` senza misurare l'impatto sulle prestazioni.
- Nessun margine di memoria per il fork.
- File RDB solo sull'host di Redis, senza copia esterna.
- Persistenza attiva su un'istanza di sola cache, con costi inutili.

## Caso realistico

Un'istanza di 24 GB su un host da 32 GB viene terminata dal kernel ogni giorno verso le 13. Il log mostra un `BGSAVE` all'inizio del picco di traffico: con molte scritture, le pagine copiate durante il fork portano la memoria oltre il disponibile. La soluzione approvata: host con 48 GB, snapshot spostati fuori dal picco e persistenza AOF `everysec` per ridurre la dipendenza dagli snapshot. `latest_fork_usec` e la memoria durante lo snapshot entrano nella dashboard.

## Esercitazione

1. In laboratorio carica 1 GB di dati e genera scritture continue mentre esegui `BGSAVE`; misura la memoria del sistema.
2. Simula un crash (termina il processo) con solo RDB e poi con AOF `everysec`; confronta i dati persi.
3. Leggi `INFO persistence` e spiega ogni campo di stato.

## Criteri di successo

- Sai stimare la perdita massima di dati per ciascuna configurazione.
- Hai misurato la memoria aggiuntiva richiesta dal fork nel tuo carico.

## Autovalutazione

1. Perché il fork può richiedere fino al doppio della memoria?
2. Quale perdita accetti con `appendfsync everysec`?
3. Perché la persistenza locale non sostituisce il backup?

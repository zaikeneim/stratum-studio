---
id: redis-troubleshooting
kind: lesson
title: "Troubleshooting Redis: latenza, comandi lenti, big key, memoria e connessioni"
track: track-redis
order: 4
level: avanzato
skill_level: L3
diataxis: troubleshooting
tech: [redis]
tags: [troubleshooting, latency, slowlog, big-key, memory, fragmentation, observability]
prerequisites: [redis-data-structures-caching, redis-persistence]
links: [term-redis-slowlog, term-redis-big-key, term-redis-eviction-policy]
objectives:
  - "Trovare i comandi che bloccano il thread principale"
  - "Individuare big key e chiavi calde senza degradare il servizio"
  - "Leggere i segnali di memoria, frammentazione e connessioni"
compatible_versions:
  - "Redis 7.x; i concetti valgono anche per Valkey 7.2+"
quiz:
  - question: "Durante le ore di punta tutti i client vedono picchi di latenza di 2 secondi. Lo SLOWLOG mostra KEYS session:*. Perché influisce su tutti?"
    options:
      - "Perché KEYS cancella le chiavi"
      - "Perché KEYS scorre tutte le chiavi in un solo comando, bloccando il thread principale che serve tutti i client"
      - "Perché KEYS usa la rete in modo intensivo"
      - "Perché KEYS disattiva la persistenza"
    answer: 1
    explanation: "KEYS è O(N) sul numero di chiavi e blocca Redis per tutta la sua durata. Si usa SCAN, che procede a piccoli passi senza bloccare."
  - question: "INFO memory mostra mem_fragmentation_ratio a 0,7. Cosa indica?"
    options:
      - "Frammentazione alta"
      - "Che il processo usa meno memoria fisica di quella allocata da Redis: probabilmente parte della memoria è in swap"
      - "Che la cache è vuota"
      - "Che l'eviction è disattivata"
    answer: 1
    explanation: "Un rapporto molto sotto 1 indica che parte dei dati non è in RAM ma in swap, con latenze molto alte. Un rapporto molto sopra 1,5 indica frammentazione."
sources:
  - title: "Redis docs — Diagnosing latency issues"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/
  - title: "Redis docs — SLOWLOG GET"
    url: https://redis.io/docs/latest/commands/slowlog-get/
  - title: "Redis docs — SCAN"
    url: https://redis.io/docs/latest/commands/scan/
  - title: "Redis docs — MEMORY USAGE"
    url: https://redis.io/docs/latest/commands/memory-usage/
  - title: "Redis docs — redis-cli (big keys and latency)"
    url: https://redis.io/docs/latest/develop/tools/cli/
  - title: "Redis docs — INFO"
    url: https://redis.io/docs/latest/commands/info/
last_reviewed: 2026-12-17
---

## Concetti

- **Thread principale**: esegue tutti i comandi uno alla volta. Un comando lungo ferma gli altri.
- **SLOWLOG**: registro in memoria dei comandi che superano una soglia di tempo di esecuzione (`slowlog-log-slower-than`, default 10 ms). Non include i tempi di rete.
- **Big key**: una chiave con un valore molto grande (una lista di milioni di elementi, una stringa di decine di MB). Lettura, cancellazione e migrazione costano molto.
- **Frammentazione**: differenza fra memoria allocata da Redis e memoria fisica usata dal processo (`mem_fragmentation_ratio`).

## Come funziona

La latenza percepita è la somma di rete, coda di attesa e tempo di esecuzione. Lo SLOWLOG misura solo l'esecuzione: se i comandi sono veloci ma la latenza è alta, si cercano altre cause (rete, fork per la persistenza, swap, CPU dell'host).

I comandi O(N) su grandi insiemi bloccano: `KEYS`, `SMEMBERS` o `HGETALL` su strutture grandi, `DEL` di una big key (si usa `UNLINK`, che libera la memoria in background), `LRANGE` su liste lunghe. `redis-cli --bigkeys` e `--memkeys` trovano le chiavi più grandi usando `SCAN`, ma vanno eseguiti su una replica o fuori dal picco.

`INFO memory` mostra `used_memory`, `used_memory_rss` e la frammentazione; `INFO clients` le connessioni e i client bloccati; `INFO stats` gli `evicted_keys` e le connessioni rifiutate.

## Diagramma

```
latenza alta
 ├─ SLOWLOG con comandi O(N)  -> KEYS, big key, HGETALL su hash enormi -> SCAN, UNLINK, ridisegno
 ├─ SLOWLOG vuoto             -> rete · fork (latest_fork_usec) · swap (fragmentation < 1) · CPU host
 ├─ memoria al limite         -> evicted_keys · big key · TTL mancanti
 └─ connessioni               -> connected_clients · rejected_connections · pool dei client
```

## Esempio

```
redis-cli --askpass -h cache.internal SLOWLOG GET 10
redis-cli --askpass -h cache.internal --latency-history -i 5
redis-cli --askpass -h cache-replica.internal --bigkeys -i 0.1
redis-cli --askpass -h cache.internal MEMORY USAGE leaderboard:global
redis-cli --askpass -h cache.internal INFO memory
```

`--bigkeys -i 0.1` fa una pausa di 0,1 secondi ogni 100 chiavi analizzate, per limitare il carico; si esegue su una replica.

## Comandi

```
redis-cli --askpass -h cache.internal INFO
redis-cli --askpass -h cache.internal SLOWLOG GET 20
redis-cli --askpass -h cache.internal LATENCY DOCTOR
redis-cli --askpass -h cache.internal CLIENT LIST
redis-cli --askpass -h cache.internal SCAN 0 MATCH session:* COUNT 100
```

`CLIENT LIST` può mostrare indirizzi e nomi dei client: va trattato come dato sensibile nei report. `CLIENT KILL`, `UNLINK` e `CONFIG SET` modificano il sistema e richiedono approvazione.

## Errori comuni

- `KEYS` in codice applicativo o in script di manutenzione su istanze di produzione.
- Cancellare una big key con `DEL` durante il picco.
- Leggere lo SLOWLOG come misura della latenza totale.
- `--bigkeys` sul master nelle ore di punta.
- Ignorare lo swap sull'host di Redis.

## Caso realistico

Ogni ora, per pochi secondi, l'API va in timeout. Lo SLOWLOG mostra un `DEL leaderboard:global` da 1,8 secondi eseguito da un job orario che ricostruisce la classifica: il sorted set ha 6 milioni di elementi. Il job viene modificato per scrivere su una nuova chiave e scambiarla con `RENAME`, eliminando la vecchia con `UNLINK`. I timeout spariscono; un allarme sulla dimensione delle chiavi entra nelle verifiche settimanali.

## Esercitazione

1. In laboratorio crea 2 milioni di chiavi ed esegui `KEYS *` misurando la latenza di un altro client con `--latency`.
2. Ripeti con `SCAN` e confronta.
3. Crea una big key e confronta `DEL` e `UNLINK` con `--latency-history`.

## Criteri di successo

- Sai distinguere una latenza dovuta a comandi lenti da una dovuta a rete, fork o swap.
- Ogni intervento proposto ha un'evidenza raccolta con comandi in sola lettura.

## Autovalutazione

1. Perché lo SLOWLOG può essere vuoto anche con latenza alta?
2. Che differenza c'è fra `DEL` e `UNLINK`?
3. Come trovi le big key senza degradare il servizio?

---
id: redis-data-structures-caching
kind: lesson
title: "Strutture dati, pattern di cache, scadenze ed eviction"
track: track-redis
order: 1
level: base
skill_level: L1
diataxis: explanation
tech: [redis]
tags: [data-structures, cache-aside, ttl, eviction, maxmemory, use-cases]
links: [term-redis-cache-aside, term-redis-ttl, term-redis-eviction-policy]
objectives:
  - "Scegliere la struttura dati Redis adatta a un caso d'uso"
  - "Applicare il pattern cache-aside con scadenze e invalidazione"
  - "Configurare maxmemory ed eviction in modo coerente con l'uso di Redis"
compatible_versions:
  - "Redis 7.x; i concetti valgono anche per Valkey 7.2+"
quiz:
  - question: "Redis è usato solo come cache, con maxmemory impostato e la policy predefinita noeviction. Cosa succede quando la memoria si riempie?"
    options:
      - "Redis rimuove le chiavi meno usate"
      - "Le scritture che richiedono memoria falliscono con un errore OOM; le letture continuano"
      - "Redis si riavvia"
      - "Le chiavi vengono scritte su disco"
    answer: 1
    explanation: "Con noeviction Redis rifiuta i comandi che aumenterebbero la memoria. Per una cache pura si sceglie una policy come allkeys-lru o allkeys-lfu, che libera spazio rimuovendo chiavi."
  - question: "Nel pattern cache-aside, cosa fa l'applicazione quando la chiave non è in cache?"
    options:
      - "Restituisce un errore"
      - "Legge dal database, scrive il valore in Redis con una scadenza e lo restituisce"
      - "Attende che Redis carichi il dato dal database"
      - "Scrive nel database e poi in Redis"
    answer: 1
    explanation: "In cache-aside è l'applicazione a gestire la cache: in caso di miss legge dalla fonte e popola Redis con un TTL. Redis non conosce il database."
sources:
  - title: "Redis docs — Understand Redis data types"
    url: https://redis.io/docs/latest/develop/data-types/
  - title: "Redis docs — Key eviction"
    url: https://redis.io/docs/latest/develop/reference/eviction/
  - title: "Redis docs — EXPIRE"
    url: https://redis.io/docs/latest/commands/expire/
  - title: "Redis docs — Client-side caching and caching patterns"
    url: https://redis.io/docs/latest/develop/reference/client-side-caching/
last_reviewed: 2026-12-17
---

## Concetti

- **Strutture dati**: string (valori, contatori), hash (oggetti con campi), list (code semplici), set (insiemi senza duplicati), sorted set (classifiche, finestre temporali), stream (log di eventi con gruppi di consumatori).
- **Cache-aside**: l'applicazione legge prima da Redis e, in caso di assenza, dalla fonte, poi popola la cache.
- **TTL**: scadenza di una chiave in secondi o millisecondi; alla scadenza la chiave viene rimossa.
- **maxmemory ed eviction**: il limite di memoria e la policy con cui Redis libera spazio (`noeviction`, `allkeys-lru`, `allkeys-lfu`, `volatile-lru`, `volatile-ttl` e altre).

## Come funziona

Redis tiene tutti i dati in memoria ed esegue i comandi su un singolo thread principale: ogni comando è atomico e veloce, ma un comando lento blocca tutti gli altri.

Nel pattern cache-aside la chiave ha un TTL, così un dato non aggiornato prima o poi scade; quando la fonte cambia, l'applicazione cancella la chiave (invalidazione). Le scadenze tutte uguali producono ondate di miss contemporanei: si aggiunge una variazione casuale al TTL.

Quando la memoria usata supera `maxmemory`, la policy decide: `noeviction` (predefinita) rifiuta le scritture, `allkeys-*` rimuove qualunque chiave, `volatile-*` solo quelle con TTL. Se Redis contiene anche dati non ricostruibili (sessioni, code), una policy `allkeys-*` li può cancellare: in quel caso si separano cache e dati in istanze diverse.

## Diagramma

```
GET product:42 ── hit ──> risposta
      └─ miss ──> DB ──> SET product:42 <json> EX 600+rand(60) ──> risposta
aggiornamento prodotto ──> DB ──> DEL product:42

memoria > maxmemory
  noeviction   -> errore OOM sulle scritture
  allkeys-lru  -> rimuove le chiavi usate meno di recente
```

## Esempio

Configurazione di un'istanza usata solo come cache:

```
maxmemory 4gb
maxmemory-policy allkeys-lfu
```

Lettura con cache-aside (pseudocodice):

```
value = redis.GET("product:42")
if value is null:
    value = db.load_product(42)
    redis.SET("product:42", value, EX = 600 + random(0, 60))
return value
```

## Comandi

```
redis-cli --askpass -h cache.internal INFO memory
redis-cli --askpass -h cache.internal INFO stats
redis-cli --askpass -h cache.internal CONFIG GET maxmemory*
redis-cli --askpass -h cache.internal TTL product:42
redis-cli --askpass -h cache.internal TYPE product:42
```

`--askpass` chiede la password senza scriverla nel comando né nella cronologia. In `INFO stats` il rapporto fra `keyspace_hits` e `keyspace_misses` dà il tasso di successo della cache; `evicted_keys` dice se l'eviction sta lavorando. `CONFIG SET` modifica la configurazione e si esegue solo con approvazione.

## Errori comuni

- Cache senza TTL che cresce fino al limite.
- `noeviction` su un'istanza di sola cache, con errori OOM sulle scritture.
- Policy `allkeys-*` su un'istanza che contiene anche sessioni o code.
- TTL identici che generano picchi di miss.
- Valori enormi in una sola chiave (big key).

## Caso realistico

Dopo una campagna promozionale le API restituiscono errori `OOM command not allowed`. L'istanza Redis, usata come cache, aveva `maxmemory` impostato ma la policy predefinita `noeviction`: a memoria piena rifiutava le scritture della cache e l'applicazione trattava l'errore come fatale. Con `allkeys-lfu`, approvato e applicato in una finestra di modifica, e con l'applicazione che ignora gli errori di scrittura della cache, il servizio resta disponibile anche a memoria piena.

## Esercitazione

1. In laboratorio imposta `maxmemory 50mb` con `noeviction` e scrivi chiavi fino al limite; osserva l'errore.
2. Ripeti con `allkeys-lru` e osserva `evicted_keys` in `INFO stats`.
3. Implementa cache-aside con TTL variabile e misura il tasso di successo.

## Criteri di successo

- Sai motivare la policy di eviction per un'istanza di sola cache e per una che contiene dati.
- Il tasso di successo della cache è misurato, non stimato.

## Autovalutazione

1. Perché un comando lento blocca tutti i client di Redis?
2. Quando `volatile-lru` è preferibile ad `allkeys-lru`?
3. Perché si aggiunge una variazione casuale al TTL?

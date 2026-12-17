---
id: term-redis-hash-slot
kind: term
title: "Hash slot"
aliases: ["hash tag"]
tech: ["redis"]
tags: ["scalability"]
links: ["redis-high-availability"]
sources:
  - title: "Redis docs — Redis cluster specification"
    url: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/
last_reviewed: 2026-12-17
---

Uno dei 16384 slot in cui Redis Cluster divide lo spazio delle chiavi; lo slot si calcola dalla chiave, o dalla sua parte fra graffe (hash tag).

## Esempio

`user:{1}:profile` e `user:{1}:settings` hanno lo stesso slot perché condividono la hash tag `1`.

## Rilevanza operativa

Le hash tag permettono operazioni multi-chiave, ma una tag troppo generica concentra il carico su un solo master.

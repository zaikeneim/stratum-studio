---
id: term-redis-cache-aside
kind: term
title: "Cache-aside"
aliases: ["lazy loading"]
tech: ["redis"]
tags: ["caching"]
links: ["redis-data-structures-caching"]
sources:
  - title: "Redis docs — Client-side caching"
    url: https://redis.io/docs/latest/develop/reference/client-side-caching/
last_reviewed: 2026-12-17
---

Pattern in cui l'applicazione legge prima dalla cache e, in caso di assenza, legge dalla fonte e popola la cache con una scadenza.

## Esempio

`GET product:42`; se assente, lettura dal database e `SET product:42 <valore> EX 630`.

## Rilevanza operativa

L'applicazione deve gestire invalidazione e scadenze e continuare a funzionare se la cache non è disponibile.

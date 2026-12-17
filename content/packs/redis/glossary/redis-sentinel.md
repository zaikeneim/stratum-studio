---
id: term-redis-sentinel
kind: term
title: "Redis Sentinel"
aliases: ["Sentinel"]
tech: ["redis"]
tags: ["high-availability"]
links: ["redis-high-availability"]
sources:
  - title: "Redis docs — High availability with Redis Sentinel"
    url: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/
last_reviewed: 2026-12-17
---

Insieme di processi che sorvegliano un master Redis e le sue repliche, eseguono il failover con un quorum e comunicano ai client il master corrente.

## Esempio

Tre Sentinel su host diversi con `sentinel monitor sessions 10.0.1.10 6379 2`.

## Rilevanza operativa

Servono almeno tre Sentinel su host o zone diverse e client che scoprono il master tramite Sentinel.

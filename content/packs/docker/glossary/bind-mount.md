---
id: term-docker-bind-mount
kind: term
title: "Bind mount"
tech: ["docker"]
tags: ["storage", "security"]
links: ["docker-runtime-signals-networks-volumes"]
sources:
  - title: "Docker docs — Bind mounts"
    url: https://docs.docker.com/engine/storage/bind-mounts/
last_reviewed: 2026-12-17
---

Una cartella o un file dell'host montati direttamente nel container.

## Esempio

Il codice sorgente montato in un container di sviluppo per vedere subito le modifiche.

## Rilevanza operativa

Dà al container accesso a una parte del file system dell'host: va limitato al necessario, in sola lettura dove possibile, e mai al socket di Docker senza motivo.

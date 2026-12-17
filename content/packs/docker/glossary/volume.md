---
id: term-docker-volume
kind: term
title: "Volume Docker"
aliases: ["docker volume"]
tech: ["docker"]
tags: ["storage"]
links: ["docker-runtime-signals-networks-volumes", "docker-compose-healthchecks"]
sources:
  - title: "Docker docs — Volumes"
    url: https://docs.docker.com/engine/storage/volumes/
last_reviewed: 2026-12-17
---

Spazio di archiviazione gestito da Docker, indipendente dal ciclo di vita del container e dalla struttura delle cartelle dell'host.

## Esempio

Il volume `pgdata` conserva i dati del database quando il container viene ricreato.

## Rilevanza operativa

Non è rigenerabile: `docker volume rm`, `docker compose down -v` e `docker system prune --volumes` cancellano dati.

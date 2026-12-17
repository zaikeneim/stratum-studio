---
id: term-docker-healthcheck
kind: term
title: "Healthcheck"
aliases: ["HEALTHCHECK"]
tech: ["docker"]
tags: ["runtime", "availability"]
links: ["docker-compose-healthchecks"]
sources:
  - title: "Dockerfile reference — HEALTHCHECK"
    url: https://docs.docker.com/reference/dockerfile/#healthcheck
last_reviewed: 2026-12-17
---

Un comando eseguito periodicamente nel container che ne dichiara lo stato: starting, healthy o unhealthy.

## Esempio

`pg_isready` come healthcheck del database e `depends_on` con `condition: service_healthy` per l'API in Compose.

## Rilevanza operativa

Kubernetes ignora l'HEALTHCHECK dell'immagine: lì servono liveness, readiness e startup probe nel manifest.

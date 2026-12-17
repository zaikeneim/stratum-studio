---
id: term-docker-compose
kind: term
title: "Docker Compose"
aliases: ["compose"]
tech: ["docker"]
tags: ["local-development"]
links: ["docker-compose-healthchecks"]
sources:
  - title: "Docker docs — Docker Compose"
    url: https://docs.docker.com/compose/
last_reviewed: 2026-12-17
---

Lo strumento che descrive in un file YAML servizi, reti e volumi di un ambiente multi-container e li gestisce insieme.

## Esempio

Un `compose.yaml` con database e API per lo sviluppo locale, avviato con `docker compose up`.

## Rilevanza operativa

Adatto a sviluppo e test; non equivale a un ambiente Kubernetes. I file `.env` con valori reali non vanno versionati.

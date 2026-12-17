---
id: term-docker-build-cache
kind: term
title: "Cache di build"
aliases: ["build cache"]
tech: ["docker"]
tags: ["build"]
links: ["docker-images-layers-build", "docker-troubleshooting"]
sources:
  - title: "Docker docs — Docker build cache"
    url: https://docs.docker.com/build/cache/
last_reviewed: 2026-12-17
---

Il riuso dei layer già costruiti quando un'istruzione e i suoi input non sono cambiati. Dal primo cambiamento in poi tutti i layer vengono ricostruiti.

## Esempio

Copiando prima i file di lock e poi il codice, una modifica al codice non reinstalla le dipendenze.

## Rilevanza operativa

La cache occupa disco sugli host di build: va pulita in modo mirato, perché è rigenerabile a differenza dei volumi.

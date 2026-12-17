---
id: term-docker-multi-stage-build
kind: term
title: "Build multi-stage"
aliases: ["multi-stage build"]
tech: ["docker"]
tags: ["build"]
links: ["docker-images-layers-build"]
sources:
  - title: "Docker docs — Multi-stage builds"
    url: https://docs.docker.com/build/building/multi-stage/
last_reviewed: 2026-12-17
---

Un Dockerfile con più `FROM`: gli stage intermedi compilano, quello finale copia solo gli artefatti con `COPY --from`.

## Esempio

Uno stage con il compilatore Go produce un binario statico; lo stage finale contiene solo il binario.

## Rilevanza operativa

Riduce dimensione e superficie d'attacco dell'immagine, e tiene fuori dall'immagine finale strumenti e file di build.

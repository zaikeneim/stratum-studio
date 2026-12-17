---
id: term-docker-buildkit
kind: term
title: "BuildKit"
tech: ["docker"]
tags: ["build", "security"]
links: ["docker-secure-images"]
sources:
  - title: "Docker docs — BuildKit"
    url: https://docs.docker.com/build/buildkit/
last_reviewed: 2026-12-17
---

Il motore di build di Docker, predefinito da Docker Engine 23: esegue gli stage in parallelo, gestisce la cache e offre secret mount, attestazioni SBOM e provenance.

## Esempio

`RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci` usa un file di credenziali solo durante quel comando.

## Rilevanza operativa

È lo strumento corretto per i segreti di build: non scrive il segreto in nessun layer né nei metadati.

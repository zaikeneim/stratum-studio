---
id: term-docker-dockerfile
kind: term
title: "Dockerfile"
tech: ["docker"]
tags: ["build"]
links: ["docker-images-layers-build"]
sources:
  - title: "Dockerfile reference"
    url: https://docs.docker.com/reference/dockerfile/
last_reviewed: 2026-12-17
---

Il file di istruzioni con cui il builder produce un'immagine, letto dall'alto in basso: immagine base, file da copiare, comandi da eseguire, utente e comando di avvio.

## Esempio

Un Dockerfile multi-stage con uno stage di build Node.js e uno stage finale con soli artefatti.

## Rilevanza operativa

L'ordine delle istruzioni decide l'efficacia della cache e cosa finisce nei layer; va revisionato come il codice.

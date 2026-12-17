---
id: term-docker-layer
kind: term
title: "Layer"
aliases: ["strato dell'immagine"]
tech: ["docker"]
tags: ["build"]
links: ["docker-images-layers-build", "docker-secure-images"]
sources:
  - title: "Docker docs — Understanding the image layers"
    url: https://docs.docker.com/get-started/docker-concepts/building-images/understanding-image-layers/
last_reviewed: 2026-12-17
---

Uno strato immutabile del file system di un'immagine, prodotto da un'istruzione che modifica file (`RUN`, `COPY`, `ADD`). I layer si sommano e sono condivisi fra immagini.

## Esempio

Il layer di `RUN npm ci` viene riusato finché non cambiano i file di lock copiati prima.

## Rilevanza operativa

Un file cancellato in un layer successivo resta nel layer in cui è stato creato: rimuovere un segreto con `rm` non lo toglie dall'immagine.

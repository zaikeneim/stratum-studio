---
id: term-docker-image-digest
kind: term
title: "Digest dell'immagine"
aliases: ["digest", "sha256"]
tech: ["docker"]
tags: ["distribution", "security"]
links: ["docker-secure-images"]
sources:
  - title: "Docker docs — Pull an image by digest"
    url: https://docs.docker.com/reference/cli/docker/image/pull/#pull-an-image-by-digest-immutable-identifier
last_reviewed: 2026-12-17
---

L'hash del contenuto di un'immagine (`sha256:...`). A differenza di un tag, identifica sempre lo stesso contenuto.

## Esempio

`registry.example.com/orders@sha256:...` nel manifest di produzione esegue esattamente l'immagine scansionata.

## Rilevanza operativa

Un tag può essere ripubblicato su un contenuto diverso; il deploy per digest rende il rilascio riproducibile e verificabile.

---
id: term-docker-oci
kind: term
title: "OCI"
aliases: ["Open Container Initiative"]
tech: ["docker"]
tags: ["standard"]
links: ["docker-images-layers-build"]
sources:
  - title: "OCI Image Format Specification"
    url: https://github.com/opencontainers/image-spec
last_reviewed: 2026-12-17
---

Gli standard aperti per il formato delle immagini, del runtime e della distribuzione dei container, condivisi da Docker, containerd, CRI-O e dai registri.

## Esempio

Un'immagine costruita con Docker viene eseguita senza modifiche da containerd su un nodo Kubernetes.

## Rilevanza operativa

Grazie allo standard, la rimozione di dockershim da Kubernetes non ha richiesto di ricostruire le immagini.

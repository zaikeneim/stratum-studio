---
id: term-docker-sbom
kind: term
title: "SBOM"
aliases: ["Software Bill of Materials"]
tech: ["docker"]
tags: ["security", "supply-chain"]
links: ["docker-secure-images"]
sources:
  - title: "Docker docs — SBOM attestations"
    url: https://docs.docker.com/build/metadata/attestations/sbom/
last_reviewed: 2026-12-17
---

L'elenco dei componenti software contenuti in un'immagine (pacchetti di sistema, librerie e versioni), allegabile all'immagine come attestazione.

## Esempio

Quando viene pubblicata una vulnerabilità di una libreria, lo SBOM dice subito quali immagini la contengono.

## Rilevanza operativa

Rende misurabile l'esposizione della catena di fornitura; la scansione delle vulnerabilità basata su di esso va ripetuta nel tempo.

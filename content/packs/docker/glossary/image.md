---
id: term-docker-image
kind: term
title: "Immagine container"
aliases: ["container image", "immagine Docker"]
tech: ["docker"]
tags: ["build"]
links: ["docker-images-layers-build"]
sources:
  - title: "Docker docs — What is an image?"
    url: https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-an-image/
last_reviewed: 2026-12-17
---

Pacchetto immutabile con il file system a layer e i metadati (comando di avvio, utente, variabili, porte) necessari a eseguire un container. Il formato è lo standard OCI.

## Esempio

`registry.example.com/orders:1.8.2` costruita con Docker ed eseguita da containerd su Kubernetes.

## Rilevanza operativa

Tutto ciò che entra nell'immagine è leggibile da chi può scaricarla: niente segreti, e riferimento per digest in produzione.

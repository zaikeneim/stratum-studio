---
id: term-docker-registry
kind: term
title: "Registro di immagini"
aliases: ["container registry", "registry"]
tech: ["docker"]
tags: ["distribution", "security"]
links: ["docker-secure-images", "docker-troubleshooting"]
sources:
  - title: "Docker docs — What is a registry?"
    url: https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-registry/
last_reviewed: 2026-12-17
---

Il servizio che conserva e distribuisce le immagini (per esempio Docker Hub, Amazon ECR, Harbor), organizzate in repository e tag.

## Esempio

La pipeline pubblica `registry.example.com/orders:1.8.2`; i nodi del cluster la scaricano al deploy.

## Rilevanza operativa

Il push su un registro è un'operazione verso un sistema esterno: va eseguito solo in modo esplicito e autorizzato. Errori di pull tipici: tag inesistente, credenziali, limiti di richieste.

---
id: term-docker-container
kind: term
title: "Container"
tech: ["docker"]
tags: ["runtime"]
links: ["docker-runtime-signals-networks-volumes", "docker-troubleshooting"]
sources:
  - title: "Docker docs — What is a container?"
    url: https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-container/
last_reviewed: 2026-12-17
---

Un processo isolato dal resto del sistema tramite namespace (processi, rete, file system) e limitato tramite cgroup, avviato da un'immagine.

## Esempio

`docker run --memory 512m orders:1.8.2` avvia un container con un limite di memoria.

## Rilevanza operativa

Il file system scrivibile del container si perde alla sua rimozione: i dati da conservare vanno in volumi.

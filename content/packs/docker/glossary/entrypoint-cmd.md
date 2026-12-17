---
id: term-docker-entrypoint-cmd
kind: term
title: "ENTRYPOINT e CMD"
tech: ["docker"]
tags: ["runtime", "build"]
links: ["docker-runtime-signals-networks-volumes", "docker-troubleshooting"]
sources:
  - title: "Dockerfile reference — How CMD and ENTRYPOINT interact"
    url: https://docs.docker.com/reference/dockerfile/#understand-how-cmd-and-entrypoint-interact
last_reviewed: 2026-12-17
---

Le istruzioni che definiscono il comando di avvio del container: `ENTRYPOINT` il programma, `CMD` gli argomenti predefiniti (o il comando, se non c'è ENTRYPOINT).

## Esempio

`ENTRYPOINT ["node"]` e `CMD ["dist/server.js"]`; in Kubernetes `command` sostituisce ENTRYPOINT e `args` sostituisce CMD.

## Rilevanza operativa

Un percorso errato produce exit code 127 all'avvio; la forma shell influisce sulla consegna dei segnali.

---
id: term-docker-pid-1
kind: term
title: "PID 1 nel container"
aliases: ["processo principale"]
tech: ["docker"]
tags: ["runtime", "signals"]
links: ["docker-runtime-signals-networks-volumes"]
sources:
  - title: "Dockerfile reference — Shell and exec form"
    url: https://docs.docker.com/reference/dockerfile/#shell-and-exec-form
last_reviewed: 2026-12-17
---

Il primo processo del container: riceve i segnali di arresto e, quando termina, termina il container. Senza un gestore esplicito ignora SIGTERM.

## Esempio

Con `CMD node server.js` in forma shell, PID 1 è `/bin/sh` e il segnale può non arrivare a Node.js.

## Rilevanza operativa

Forma exec, gestione di SIGTERM o un init minimale (`--init`) sono necessari per arresti puliti, in Docker come in Kubernetes.

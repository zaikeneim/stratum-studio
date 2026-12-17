---
id: term-k8s-rolling-update
kind: term
title: "Rolling update"
aliases: ["aggiornamento progressivo"]
tech: ["kubernetes"]
tags: ["release"]
links: ["k8s-pod-deployment-rollout"]
sources:
  - title: "Kubernetes docs — Rolling Update Deployment"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-update-deployment
last_reviewed: 2026-12-17
---

Strategia di rilascio che sostituisce gradualmente i Pod della versione precedente con quelli nuovi, mantenendo il servizio disponibile.

## Esempio

Con 4 repliche, maxSurge 1 e maxUnavailable 0, il Deployment crea un Pod nuovo, attende che sia Ready, ne ferma uno vecchio e ripete.

## Rilevanza operativa

Durante il rolling update convivono due versioni: API, schema dei dati e messaggi devono essere compatibili fra le due.

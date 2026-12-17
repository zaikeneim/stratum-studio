---
id: term-k8s-gitops
kind: term
title: "GitOps"
tech: ["kubernetes"]
tags: ["release", "automation"]
links: ["k8s-helm-gitops"]
sources:
  - title: "OpenGitOps — GitOps principles"
    url: https://opengitops.dev/
last_reviewed: 2026-12-17
---

Modello operativo in cui lo stato desiderato è dichiarativo, versionato e immutabile, viene prelevato automaticamente da un agente e riconciliato di continuo.

## Esempio

La pipeline aggiorna il tag dell'immagine nel repository; Argo CD o Flux rileva la modifica e la applica al cluster.

## Rilevanza operativa

Le correzioni manuali vengono annullate alla riconciliazione se non riportate nel repository; il rollback è un revert.

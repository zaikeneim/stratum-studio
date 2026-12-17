---
id: term-k8s-secret
kind: term
title: "Secret"
tech: ["kubernetes"]
tags: ["configuration", "security"]
links: ["k8s-configmap-secret"]
sources:
  - title: "Kubernetes docs — Secrets"
    url: https://kubernetes.io/docs/concepts/configuration/secret/
last_reviewed: 2026-12-17
---

Oggetto per dati sensibili (password, token, certificati), con valori codificati in base64 e protezioni aggiuntive: RBAC dedicato, cifratura a riposo opzionale, montaggio su tmpfs.

## Esempio

Le credenziali del database montate come file in `/var/run/secrets/db`.

## Rilevanza operativa

Il base64 non è cifratura. Chi può creare Pod in un namespace può leggerne i Secret; i valori non vanno mai in Git, log o report.

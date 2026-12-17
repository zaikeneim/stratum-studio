---
id: term-k8s-deployment
kind: term
title: "Deployment"
tech: ["kubernetes"]
tags: ["workload", "release"]
links: ["k8s-pod-deployment-rollout"]
sources:
  - title: "Kubernetes docs — Deployments"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/
last_reviewed: 2026-12-17
---

Il controller per i carichi stateless: gestisce i ReplicaSet, esegue rolling update e consente il rollback a una revisione precedente.

## Esempio

Cambiare l'immagine di un Deployment avvia un rolling update governato da maxSurge e maxUnavailable.

## Rilevanza operativa

Il rollout avanza quando i nuovi Pod sono Ready: senza una readiness probe corretta un rilascio difettoso risulta completato.

---
id: term-k8s-replicaset
kind: term
title: "ReplicaSet"
tech: ["kubernetes"]
tags: ["workload"]
links: ["k8s-pod-deployment-rollout"]
sources:
  - title: "Kubernetes docs — ReplicaSet"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/
last_reviewed: 2026-12-17
---

Il controller che mantiene un numero stabilito di Pod uguali a un template, scelti tramite label.

## Esempio

Un Deployment con 3 repliche crea un ReplicaSet; a ogni modifica del template ne crea uno nuovo e porta a zero il precedente.

## Rilevanza operativa

Raramente si gestisce a mano: i ReplicaSet di un Deployment a zero repliche sono la cronologia usata dal rollback.

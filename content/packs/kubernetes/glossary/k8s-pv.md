---
id: term-k8s-pv
kind: term
title: "PersistentVolume"
aliases: ["PV"]
tech: ["kubernetes"]
tags: ["storage"]
links: ["k8s-storage-pv-pvc-storageclass"]
sources:
  - title: "Kubernetes docs — Persistent Volumes"
    url: https://kubernetes.io/docs/concepts/storage/persistent-volumes/
last_reviewed: 2026-12-17
---

Un volume di storage del cluster con capacità, access mode e reclaim policy, creato di solito dal provisioning dinamico di un driver CSI.

## Esempio

Un PV da 50Gi legato al PVC `data-db-0`, con reclaimPolicy Retain.

## Rilevanza operativa

Con reclaimPolicy Delete la cancellazione del PVC elimina anche il volume e i dati; con Retain il PV resta Released per un recupero manuale.

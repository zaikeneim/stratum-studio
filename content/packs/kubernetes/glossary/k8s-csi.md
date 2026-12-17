---
id: term-k8s-csi
kind: term
title: "CSI"
aliases: ["Container Storage Interface", "driver di storage"]
tech: ["kubernetes"]
tags: ["storage", "node"]
links: ["k8s-worker-node", "k8s-storage-pv-pvc-storageclass"]
sources:
  - title: "Kubernetes docs — Volumes (CSI)"
    url: https://kubernetes.io/docs/concepts/storage/volumes/#csi
last_reviewed: 2026-12-17
---

L'interfaccia standard con cui driver esterni forniscono a Kubernetes volumi di storage: creazione, collegamento al nodo, montaggio, snapshot ed espansione.

## Esempio

Il driver EBS CSI crea un disco EBS quando un PVC chiede la StorageClass che lo usa.

## Rilevanza operativa

Le funzioni disponibili (snapshot, espansione, access mode) dipendono dal driver: vanno verificate nella sua documentazione, non date per scontate.

---
id: term-k8s-storageclass
kind: term
title: "StorageClass"
tech: ["kubernetes"]
tags: ["storage"]
links: ["k8s-storage-pv-pvc-storageclass"]
sources:
  - title: "Kubernetes docs — Storage Classes"
    url: https://kubernetes.io/docs/concepts/storage/storage-classes/
last_reviewed: 2026-12-17
---

Descrive come creare i volumi: driver, parametri (tipo di disco, cifratura), reclaimPolicy, volumeBindingMode ed espansione.

## Esempio

Una classe con `volumeBindingMode: WaitForFirstConsumer` crea il disco nella zona del nodo scelto per il Pod.

## Rilevanza operativa

La reclaimPolicy della classe decide il destino dei dati alla cancellazione dei PVC: per i dati di produzione si sceglie in modo esplicito.

---
id: term-k8s-pvc
kind: term
title: "PersistentVolumeClaim"
aliases: ["PVC"]
tech: ["kubernetes"]
tags: ["storage"]
links: ["k8s-storage-pv-pvc-storageclass"]
sources:
  - title: "Kubernetes docs — PersistentVolumeClaims"
    url: https://kubernetes.io/docs/concepts/storage/persistent-volumes/#persistentvolumeclaims
last_reviewed: 2026-12-17
---

La richiesta di storage di un'applicazione: dimensione, access mode e StorageClass. Il Pod usa il PVC, che viene legato a un PV.

## Esempio

Un PVC da 10Gi ReadWriteOnce con classe `fast-ssd-retain` montato in `/var/lib/postgresql/data`.

## Rilevanza operativa

Un PVC Pending indica di solito una StorageClass inesistente, un driver non funzionante o, con WaitForFirstConsumer, un Pod non ancora schedulato.

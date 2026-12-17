---
id: term-k8s-statefulset
kind: term
title: "StatefulSet"
tech: ["kubernetes"]
tags: ["workload", "storage"]
links: ["k8s-statefulset-daemonset-jobs"]
sources:
  - title: "Kubernetes docs — StatefulSets"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/
last_reviewed: 2026-12-17
---

Il controller per carichi con identità: ogni replica ha un nome ordinale stabile, un record DNS tramite un Service headless e un proprio PVC che la segue quando viene ricreata.

## Esempio

Un database a 3 istanze gira come `db-0`, `db-1`, `db-2`, ciascuna con il proprio volume `data-db-N`.

## Rilevanza operativa

Lo StatefulSet non replica i dati: lo fa l'applicazione. Ridurre le repliche per default non cancella i PVC.

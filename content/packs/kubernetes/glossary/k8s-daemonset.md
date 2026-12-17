---
id: term-k8s-daemonset
kind: term
title: "DaemonSet"
tech: ["kubernetes"]
tags: ["workload", "node"]
links: ["k8s-statefulset-daemonset-jobs"]
sources:
  - title: "Kubernetes docs — DaemonSet"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/
last_reviewed: 2026-12-17
---

Il controller che esegue un Pod su ogni nodo, o su ogni nodo selezionato, e lo aggiunge automaticamente ai nodi nuovi.

## Esempio

Agenti di raccolta log, esportatori di metriche dei nodi, plugin CNI e driver CSI girano come DaemonSet.

## Rilevanza operativa

Un DaemonSet che deve girare anche su nodi con taint richiede le toleration corrispondenti; senza, quei nodi restano scoperti.

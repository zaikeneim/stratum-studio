---
id: term-k8s-kube-state-metrics
kind: term
title: "kube-state-metrics"
tech: ["kubernetes"]
tags: ["observability"]
links: ["k8s-observability"]
sources:
  - title: "kube-state-metrics — repository ufficiale"
    url: https://github.com/kubernetes/kube-state-metrics
last_reviewed: 2026-12-17
---

Servizio che espone come metriche lo stato degli oggetti di Kubernetes: repliche desiderate e disponibili, restart, fasi dei Pod, condizioni dei nodi.

## Esempio

`kube_deployment_status_replicas_available` confrontata con `kube_deployment_spec_replicas` per segnalare Deployment degradati.

## Rilevanza operativa

Complementare a metrics-server, che dà solo il consumo corrente: insieme a un sistema di metriche permette allarmi e analisi storiche.

---
id: term-k8s-hpa
kind: term
title: "HorizontalPodAutoscaler"
aliases: ["HPA"]
tech: ["kubernetes"]
tags: ["autoscaling", "capacity"]
links: ["k8s-hpa-pdb"]
sources:
  - title: "Kubernetes docs — Horizontal Pod Autoscaling"
    url: https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
last_reviewed: 2026-12-17
---

Il controller che cambia il numero di repliche di un workload in base a metriche: CPU e memoria rispetto alle requests, o metriche personalizzate ed esterne.

## Esempio

Un HPA fra 3 e 12 repliche con obiettivo del 70% di CPU rispetto alle requests.

## Rilevanza operativa

Senza requests o senza metriche l'utilizzo è sconosciuto e l'HPA non scala; se il cluster non ha capacità i Pod aggiunti restano Pending.

---
id: term-k8s-pdb
kind: term
title: "PodDisruptionBudget"
aliases: ["PDB"]
tech: ["kubernetes"]
tags: ["availability"]
links: ["k8s-hpa-pdb"]
sources:
  - title: "Kubernetes docs — Disruptions"
    url: https://kubernetes.io/docs/concepts/workloads/pods/disruptions/
last_reviewed: 2026-12-17
---

Limita quanti Pod di un'applicazione possono essere interrotti insieme dalle interruzioni volontarie (drain, espulsioni via API), con minAvailable o maxUnavailable.

## Esempio

Un PDB `maxUnavailable: 1` su un servizio a 4 repliche: il drain dei nodi procede un Pod alla volta.

## Rilevanza operativa

Non protegge dai guasti dei nodi. Un PDB che non consente alcuna interruzione blocca la manutenzione del cluster.

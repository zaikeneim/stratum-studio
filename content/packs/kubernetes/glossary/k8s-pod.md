---
id: term-k8s-pod
kind: term
title: "Pod"
tech: ["kubernetes"]
tags: ["workload"]
links: ["k8s-pod-deployment-rollout"]
sources:
  - title: "Kubernetes docs — Pods"
    url: https://kubernetes.io/docs/concepts/workloads/pods/
last_reviewed: 2026-12-17
---

L'unità minima di esecuzione: uno o più container che condividono rete (stesso indirizzo IP) e volumi e girano sempre sullo stesso nodo.

## Esempio

Un Pod con l'applicazione e un container sidecar per i log: i due comunicano su localhost e condividono un volume.

## Rilevanza operativa

Un Pod non si ripara né si sposta: viene sostituito con uno nuovo, con un altro IP. Per questo i carichi applicativi si gestiscono con controller come Deployment o StatefulSet.

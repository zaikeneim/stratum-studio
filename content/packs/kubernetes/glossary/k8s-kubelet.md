---
id: term-k8s-kubelet
kind: term
title: "kubelet"
tech: ["kubernetes"]
tags: ["node"]
links: ["k8s-worker-node"]
sources:
  - title: "Kubernetes docs — Nodes"
    url: https://kubernetes.io/docs/concepts/architecture/nodes/
last_reviewed: 2026-12-17
---

L'agente che gira su ogni nodo: registra il nodo, avvia i Pod assegnati tramite il container runtime, esegue le probe e riporta lo stato all'API server.

## Esempio

Una liveness probe fallita viene rilevata dal kubelet, che riavvia il container e registra un evento Unhealthy.

## Rilevanza operativa

Se il kubelet smette di inviare il suo heartbeat il nodo diventa NotReady e, dopo la tolleranza predefinita di 300 secondi, i suoi Pod vengono sostituiti altrove.

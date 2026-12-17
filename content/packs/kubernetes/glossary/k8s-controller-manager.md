---
id: term-k8s-controller-manager
kind: term
title: "kube-controller-manager"
aliases: ["controller manager"]
tech: ["kubernetes"]
tags: ["architecture"]
links: ["k8s-control-plane"]
sources:
  - title: "Kubernetes docs — Controllers"
    url: https://kubernetes.io/docs/concepts/architecture/controller/
last_reviewed: 2026-12-17
---

Il processo che esegue i controller integrati (Deployment, ReplicaSet, Node, Job, EndpointSlice e altri). Ogni controller confronta lo stato desiderato con quello osservato e agisce per allinearli.

## Esempio

Cancellando un Pod di un ReplicaSet, il controller dei ReplicaSet ne crea subito uno nuovo per tornare al numero desiderato.

## Rilevanza operativa

Il ciclo di riconciliazione spiega perché le modifiche manuali a oggetti gestiti vengono annullate: va cambiato l'oggetto che le possiede.

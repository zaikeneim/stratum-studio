---
id: term-k8s-container-runtime
kind: term
title: "Container runtime"
aliases: ["runtime", "CRI"]
tech: ["kubernetes"]
tags: ["node"]
links: ["k8s-worker-node"]
sources:
  - title: "Kubernetes docs — Container Runtime Interface (CRI)"
    url: https://kubernetes.io/docs/concepts/architecture/cri/
last_reviewed: 2026-12-17
---

Il software che avvia e ferma i container per conto del kubelet tramite la Container Runtime Interface. I runtime più diffusi sono containerd e CRI-O.

## Esempio

Su un nodo con containerd, `crictl ps` mostra i container gestiti dal kubelet; `docker ps` non li vede.

## Rilevanza operativa

Dalla versione 1.24 Kubernetes non supporta più Docker Engine direttamente (dockershim rimosso): le immagini costruite con Docker funzionano comunque, perché sono immagini OCI.

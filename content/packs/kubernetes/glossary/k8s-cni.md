---
id: term-k8s-cni
kind: term
title: "CNI"
aliases: ["Container Network Interface", "plugin di rete"]
tech: ["kubernetes"]
tags: ["networking", "node"]
links: ["k8s-worker-node", "k8s-ingress-gateway-networkpolicy"]
sources:
  - title: "Kubernetes docs — Network Plugins"
    url: https://kubernetes.io/docs/concepts/extend-kubernetes/compute-storage-net/network-plugins/
last_reviewed: 2026-12-17
---

La specifica e i plugin che danno un indirizzo IP a ogni Pod e realizzano la rete del cluster. Il plugin CNI è anche chi applica le NetworkPolicy.

## Esempio

Calico e Cilium applicano le NetworkPolicy; un plugin che non le supporta le accetta come oggetti senza filtrare il traffico.

## Rilevanza operativa

Nodi NotReady con condizione NetworkUnavailable e Pod senza IP indicano di solito un problema del plugin CNI.

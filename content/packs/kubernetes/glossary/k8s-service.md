---
id: term-k8s-service
kind: term
title: "Service"
tech: ["kubernetes"]
tags: ["networking"]
links: ["k8s-service-endpointslice-readiness"]
sources:
  - title: "Kubernetes docs — Service"
    url: https://kubernetes.io/docs/concepts/services-networking/service/
last_reviewed: 2026-12-17
---

Un nome e un indirizzo stabili davanti a un insieme di Pod scelti per label. Tipi: ClusterIP, NodePort, LoadBalancer e headless.

## Esempio

Il Service `orders` nel namespace `shop` è raggiungibile come `orders.shop.svc.cluster.local` e inoltra ai Pod pronti con label `app: orders`.

## Rilevanza operativa

Un Service senza endpoint pronti è la causa più comune dei 503: si controlla l'EndpointSlice prima dell'applicazione.

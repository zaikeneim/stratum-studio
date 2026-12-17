---
id: term-k8s-networkpolicy
kind: term
title: "NetworkPolicy"
tech: ["kubernetes"]
tags: ["networking", "security"]
links: ["k8s-ingress-gateway-networkpolicy"]
sources:
  - title: "Kubernetes docs — Network Policies"
    url: https://kubernetes.io/docs/concepts/services-networking/network-policies/
last_reviewed: 2026-12-17
---

Regole di filtraggio del traffico da e verso i Pod basate su label, namespace e blocchi IP. Sono solo permissive e additive; le applica il plugin CNI.

## Esempio

Una policy default deny per namespace e una policy che consente l'egress verso CoreDNS sulla porta 53.

## Rilevanza operativa

Con un egress ristretto va consentito esplicitamente il DNS; con un CNI che non le supporta le policy non hanno effetto.

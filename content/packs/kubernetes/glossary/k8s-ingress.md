---
id: term-k8s-ingress
kind: term
title: "Ingress"
tech: ["kubernetes"]
tags: ["networking"]
links: ["k8s-ingress-gateway-networkpolicy"]
sources:
  - title: "Kubernetes docs — Ingress"
    url: https://kubernetes.io/docs/concepts/services-networking/ingress/
last_reviewed: 2026-12-17
---

Oggetto che descrive regole HTTP e HTTPS (host, percorsi, TLS) verso i Service. Funziona solo se nel cluster c'è un Ingress controller.

## Esempio

Un Ingress con host `shop.example.com` e percorso `/api` verso il Service `orders`.

## Rilevanza operativa

L'API Ingress è stabile ma non riceve nuove funzionalità; le estensioni dipendono dalle annotazioni del controller, non portabili. Per nuovi progetti si valuta la Gateway API.

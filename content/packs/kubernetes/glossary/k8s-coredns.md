---
id: term-k8s-coredns
kind: term
title: "CoreDNS"
aliases: ["DNS del cluster"]
tech: ["kubernetes"]
tags: ["networking", "dns"]
links: ["k8s-service-endpointslice-readiness", "k8s-advanced-troubleshooting"]
sources:
  - title: "Kubernetes docs — Using CoreDNS for Service Discovery"
    url: https://kubernetes.io/docs/tasks/administer-cluster/coredns/
last_reviewed: 2026-12-17
---

Il server DNS del cluster: risolve i nomi dei Service e dei Pod e inoltra all'esterno le query per gli altri domini.

## Esempio

Da un Pod del namespace `shop`, `orders` si risolve grazie ai domini di ricerca; da un altro namespace serve `orders.shop`.

## Rilevanza operativa

Con `ndots:5` predefinito, i nomi esterni non qualificati generano query aggiuntive: utile saperlo quando le chiamate esterne mostrano latenze di risoluzione.

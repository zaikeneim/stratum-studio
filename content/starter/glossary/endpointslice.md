---
id: term-endpointslice
kind: term
title: EndpointSlice
aliases: [Endpoints, endpoint slice]
tech: [kubernetes]
tags: [networking]
sources:
  - title: Kubernetes docs — EndpointSlices
    url: https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/
---

Oggetto Kubernetes (API `discovery.k8s.io/v1`) che elenca gli indirizzi di rete dei Pod dietro un Service, con lo stato di ciascuno (`ready`, `serving`, `terminating`). Lo gestisce il control plane in base al `selector` del Service. Sostituisce il vecchio oggetto `Endpoints` per cluster grandi: un Service può avere più slice, ognuna con un numero limitato di endpoint.

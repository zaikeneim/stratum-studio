---
id: term-endpointslice
kind: term
title: "EndpointSlice"
aliases: ["Endpoints", "endpoint slice"]
tech: ["kubernetes"]
tags: ["networking"]
links: ["term-readiness-probe", "UNI-K8S-001"]
sources:
  - title: "Kubernetes docs — EndpointSlices"
    url: https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/
last_reviewed: 2026-12-17
---

Oggetto Kubernetes (`discovery.k8s.io/v1`) che elenca gli indirizzi dei Pod dietro un Service, con lo stato di ciascuno (`ready`, `serving`, `terminating`). Lo gestisce il control plane in base al `selector` del Service.

## Esempio

`kubectl get endpointslices -l kubernetes.io/service-name=orders -o wide` mostra tre indirizzi, uno con `ready: false` perché la sua readiness probe fallisce.

## Rilevanza operativa

È il punto di controllo più rapido davanti a un 503: nessun endpoint significa selector sbagliato o nessun Pod; endpoint non pronti significano readiness che fallisce; endpoint pronti spostano l'indagine su porte, Ingress e applicazione.

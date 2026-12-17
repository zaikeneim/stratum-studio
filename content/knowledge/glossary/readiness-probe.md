---
id: term-readiness-probe
kind: term
title: "Readiness probe"
aliases: ["readiness", "prontezza"]
tech: ["kubernetes"]
tags: ["probe", "networking"]
links: ["term-endpointslice", "term-liveness-probe", "UNI-K8S-001"]
sources:
  - title: "Kubernetes docs — Liveness, Readiness and Startup Probes"
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
last_reviewed: 2026-12-17
---

Controllo periodico del kubelet che decide se un container può ricevere traffico. Finché fallisce, il Pod resta in esecuzione ma esce dagli endpoint pronti del Service.

## Esempio

`httpGet /ready` che risponde 200 solo dopo il caricamento della cache: durante un rollout i nuovi Pod ricevono traffico solo quando sono davvero pronti.

## Rilevanza operativa

Una readiness che controlla dipendenze esterne fa uscire tutti i Pod insieme quando la dipendenza cade, trasformando un degrado in un 503 totale. Deve riflettere lo stato del processo stesso. È la prima cosa da guardare davanti a un 503.

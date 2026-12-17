---
id: term-liveness-probe
kind: term
title: "Liveness probe"
aliases: ["liveness", "vitalità"]
tech: ["kubernetes"]
tags: ["probe"]
links: ["term-readiness-probe", "term-startup-probe", "term-crashloopbackoff"]
sources:
  - title: "Kubernetes docs — Liveness, Readiness and Startup Probes"
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
last_reviewed: 2026-12-17
---

Controllo periodico del kubelet che decide se un container è bloccato senza possibilità di riprendersi: se fallisce per `failureThreshold` volte consecutive, il container viene riavviato.

## Esempio

Un processo Java in deadlock non risponde più su `/live`: dopo tre fallimenti il kubelet lo riavvia e il servizio si riprende senza intervento.

## Rilevanza operativa

Una liveness troppo aggressiva o uguale alla readiness trasforma un rallentamento (GC, picco di carico) in una catena di riavvii che peggiora la situazione. Molte applicazioni non ne hanno bisogno; se c'è, deve essere leggera e con soglie generose.

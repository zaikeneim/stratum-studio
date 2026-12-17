---
id: term-startup-probe
kind: term
title: "Startup probe"
aliases: ["startup", "probe di avvio"]
tech: ["kubernetes"]
tags: ["probe"]
links: ["term-liveness-probe", "term-readiness-probe"]
sources:
  - title: "Kubernetes docs — Liveness, Readiness and Startup Probes"
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
last_reviewed: 2026-12-17
---

Controllo che sospende liveness e readiness finché l'applicazione non ha completato l'avvio; dopo il primo successo non viene più eseguito.

## Esempio

Un'applicazione legacy che impiega fino a 3 minuti per avviarsi: `startupProbe` con `periodSeconds: 10` e `failureThreshold: 18` le concede il tempo senza indebolire la liveness successiva.

## Rilevanza operativa

Evita il compromesso fra una liveness con `initialDelaySeconds` enorme, lenta a rilevare blocchi, e una liveness rapida che uccide l'applicazione durante un avvio lento.

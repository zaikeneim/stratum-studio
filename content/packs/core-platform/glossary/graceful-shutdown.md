---
id: term-graceful-shutdown
kind: term
title: "Graceful shutdown"
aliases: ["arresto controllato", "SIGTERM"]
tech: ["kubernetes", "nodejs", "java"]
tags: ["rollout", "reliability"]
links: ["term-readiness-probe", "term-eviction", "UNI-K8S-003"]
sources:
  - title: "Kubernetes docs — Termination of Pods"
    url: https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination
last_reviewed: 2026-12-17
---

Chiusura ordinata di un processo alla ricezione di SIGTERM: smette di accettare nuove richieste, completa quelle in corso, chiude connessioni e consumer, poi termina entro `terminationGracePeriodSeconds`.

## Esempio

Un'API Node.js riceve SIGTERM durante un rollout: chiude il server HTTP, attende le richieste in corso fino a 20 secondi e chiude il pool PostgreSQL; un hook `preStop` con breve attesa lascia agli endpoint il tempo di aggiornarsi.

## Rilevanza operativa

Senza graceful shutdown ogni rollout, scale-down o eviction produce errori 502/503 e messaggi elaborati a metà. È un requisito di readiness alla produzione e si verifica con un rollout sotto carico.

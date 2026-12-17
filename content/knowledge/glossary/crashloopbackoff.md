---
id: term-crashloopbackoff
kind: term
title: "CrashLoopBackOff"
aliases: ["crash loop"]
tech: ["kubernetes"]
tags: ["pod", "troubleshooting"]
links: ["UNI-K8S-002", "term-oomkilled", "term-liveness-probe"]
sources:
  - title: "Kubernetes docs — Pod Lifecycle: container restarts"
    url: https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#container-restarts
last_reviewed: 2026-12-17
---

Stato di un Pod il cui container termina ripetutamente subito dopo l'avvio; il kubelet lo riavvia con un ritardo crescente (fino a 5 minuti) fra un tentativo e l'altro.

## Esempio

Una variabile d'ambiente obbligatoria manca dopo un rilascio: l'applicazione esce con codice 1 all'avvio, `kubectl get pods` mostra `CrashLoopBackOff` e il RESTARTS cresce.

## Rilevanza operativa

È un sintomo, non una causa. La causa si trova nei log del tentativo precedente (`kubectl logs --previous`), nel codice di uscita e negli eventi: configurazione mancante, dipendenza irraggiungibile all'avvio, OOMKilled, liveness probe troppo aggressiva.

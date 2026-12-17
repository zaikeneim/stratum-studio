---
id: term-k8s-job
kind: term
title: "Job"
tech: ["kubernetes"]
tags: ["workload", "batch"]
links: ["k8s-statefulset-daemonset-jobs"]
sources:
  - title: "Kubernetes docs — Jobs"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/job/
last_reviewed: 2026-12-17
---

Il controller per il lavoro che termina: esegue Pod finché un numero di completamenti non riesce, con retry fino a backoffLimit (default 6).

## Esempio

Una migrazione di schema eseguita come Job prima del rilascio dell'applicazione.

## Rilevanza operativa

Un Job Complete dice che il processo è uscito con 0, non che il risultato sia corretto: per backup e migrazioni serve una verifica del risultato.

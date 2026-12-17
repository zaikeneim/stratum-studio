---
id: term-k8s-cronjob
kind: term
title: "CronJob"
tech: ["kubernetes"]
tags: ["workload", "batch"]
links: ["k8s-statefulset-daemonset-jobs"]
sources:
  - title: "Kubernetes docs — CronJob"
    url: https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/
last_reviewed: 2026-12-17
---

Il controller che crea Job secondo una pianificazione in sintassi cron, con fuso orario e politica di concorrenza configurabili.

## Esempio

Un backup notturno con `schedule: "15 2 * * *"`, `timeZone: Europe/Rome` e `concurrencyPolicy: Forbid`.

## Rilevanza operativa

Con la politica predefinita Allow le esecuzioni lente si sovrappongono; servono anche un allarme sull'ultima esecuzione riuscita e la conservazione dei Job falliti.

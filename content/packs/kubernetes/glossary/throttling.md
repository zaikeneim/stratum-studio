---
id: term-throttling
kind: term
title: "Throttling"
aliases: ["CPU throttling", "rate limiting"]
tech: ["kubernetes", "linux", "api"]
tags: ["cpu", "performance"]
links: ["UNI-LINUX-002"]
sources:
  - title: "Kubernetes docs — How Pods with resource limits are run"
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/#how-pods-with-resource-limits-are-run
last_reviewed: 2026-12-17
---

Limitazione forzata del consumo di una risorsa. Per la CPU: il container che esaurisce la quota CFS di un periodo resta fermo fino al periodo successivo. Per le API: rifiuto delle richieste oltre una soglia (HTTP 429).

## Esempio

Un servizio con `limits.cpu: 500m` e picchi multi-thread mostra latenze p99 elevate con CPU media al 30%: la metrica `container_cpu_cfs_throttled_periods_total` rivela il throttling.

## Rilevanza operativa

Il throttling della CPU non produce errori ma latenza, quindi passa inosservato. Si diagnostica con le metriche cgroup, non con la CPU media. Le chiamate verso API con rate limit (cloud provider, SaaS) richiedono backoff e retry.

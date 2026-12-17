---
id: term-k8s-operator
kind: term
title: "Kubernetes Operator"
aliases: ["Operator"]
tech: ["kubernetes"]
tags: ["extension", "automation"]
links: ["k8s-operators-crd"]
sources:
  - title: "Kubernetes docs — Operator pattern"
    url: https://kubernetes.io/docs/concepts/extend-kubernetes/operator/
last_reviewed: 2026-12-17
---

Un controller che gestisce custom resource incorporando conoscenza operativa di un sistema specifico: creazione, failover, backup, aggiornamenti.

## Esempio

Un Operator che, da un oggetto `PostgresCluster`, crea StatefulSet, Service, Secret e Job di backup.

## Rilevanza operativa

Ha spesso permessi ampi e finalizer sulle risorse: va valutato (manutenzione, versioni, backup, disinstallazione) prima di adottarlo.

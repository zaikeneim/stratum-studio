---
id: term-k8s-scheduler
kind: term
title: "kube-scheduler"
aliases: ["scheduler"]
tech: ["kubernetes"]
tags: ["architecture", "scheduling"]
links: ["k8s-control-plane"]
sources:
  - title: "Kubernetes docs — Kubernetes Scheduler"
    url: https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/
last_reviewed: 2026-12-17
---

Il componente che assegna a un nodo i Pod che non ne hanno uno: filtra i nodi idonei (risorse, taint, affinity, volumi) e li ordina per punteggio.

## Esempio

Un Pod che chiede 4 CPU in un cluster con nodi da 2 CPU resta Pending con un evento FailedScheduling.

## Rilevanza operativa

Un Pod Pending si diagnostica dagli eventi dello scheduler, non dai log dell'applicazione, che non è ancora partita.

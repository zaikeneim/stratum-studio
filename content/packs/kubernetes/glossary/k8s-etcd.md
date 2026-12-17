---
id: term-k8s-etcd
kind: term
title: "etcd"
tech: ["kubernetes"]
tags: ["architecture", "backup"]
links: ["k8s-control-plane", "k8s-backup-dr"]
sources:
  - title: "Kubernetes docs — Operating etcd clusters for Kubernetes"
    url: https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/
last_reviewed: 2026-12-17
---

Database chiave-valore distribuito, basato sul protocollo Raft, in cui Kubernetes salva lo stato di tutti gli oggetti. Accetta scritture solo con la maggioranza dei membri (quorum).

## Esempio

Un cluster etcd di 3 membri tollera il guasto di 1; uno di 5 ne tollera 2.

## Rilevanza operativa

Nei cluster autogestiti lo snapshot di etcd è il backup dello stato degli oggetti: contiene anche i Secret, va cifrato e conservato fuori dal cluster.

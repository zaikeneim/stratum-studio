---
id: term-k8s-rbac
kind: term
title: "RBAC"
aliases: ["Role-Based Access Control"]
tech: ["kubernetes"]
tags: ["security", "authorization"]
links: ["k8s-rbac-serviceaccount"]
sources:
  - title: "Kubernetes docs — Using RBAC Authorization"
    url: https://kubernetes.io/docs/reference/access-authn-authz/rbac/
last_reviewed: 2026-12-17
---

Il sistema di autorizzazione basato su ruoli: Role e ClusterRole definiscono i permessi, RoleBinding e ClusterRoleBinding li assegnano a utenti, gruppi e ServiceAccount.

## Esempio

Un Role `deployer` che consente di aggiornare solo i Deployment del namespace `shop`, assegnato al ServiceAccount della pipeline.

## Rilevanza operativa

I permessi sono solo additivi: si riducono togliendo binding. I permessi effettivi si verificano con `kubectl auth can-i --as`.

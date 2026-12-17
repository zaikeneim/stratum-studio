---
id: term-k8s-serviceaccount
kind: term
title: "ServiceAccount"
tech: ["kubernetes"]
tags: ["security", "authorization"]
links: ["k8s-rbac-serviceaccount"]
sources:
  - title: "Kubernetes docs — Service Accounts"
    url: https://kubernetes.io/docs/concepts/security/service-accounts/
last_reviewed: 2026-12-17
---

L'identità con cui un Pod o un processo di automazione si autentica all'API server. I Pod ricevono un token proiettato, con scadenza e legato al Pod.

## Esempio

Un ServiceAccount `ci` per la pipeline, con un RoleBinding limitato al namespace di destinazione.

## Rilevanza operativa

Se il Pod non chiama l'API, `automountServiceAccountToken: false` elimina un token che un container compromesso potrebbe usare.

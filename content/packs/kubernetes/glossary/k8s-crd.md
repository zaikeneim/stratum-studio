---
id: term-k8s-crd
kind: term
title: "CustomResourceDefinition"
aliases: ["CRD"]
tech: ["kubernetes"]
tags: ["extension"]
links: ["k8s-operators-crd"]
sources:
  - title: "Kubernetes docs — Extend the Kubernetes API with CustomResourceDefinitions"
    url: https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/
last_reviewed: 2026-12-17
---

Aggiunge un nuovo tipo di risorsa all'API di Kubernetes, con schema di validazione e versioni. Le istanze di quel tipo sono custom resource.

## Esempio

Un Operator di database installa la CRD `PostgresCluster`; gli utenti creano oggetti di quel tipo.

## Rilevanza operativa

La CRD da sola non fa nulla: senza il suo controller le custom resource vengono salvate ma nessuno le realizza.

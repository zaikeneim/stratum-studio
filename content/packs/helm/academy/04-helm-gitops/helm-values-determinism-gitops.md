---
id: helm-values-determinism-gitops
kind: lesson
title: Chart Helm deterministici e flusso GitOps
track: track-04
order: 1
level: base
skill_level: L2
diataxis: how-to
tech: [helm, gitops, kubernetes]
tags: [helm, gitops, release, determinism]
sources:
  - title: Helm docs — Chart Best Practices
    url: https://helm.sh/docs/chart_best_practices/
---

## Perché i manifest generati devono essere deterministici

In un flusso GitOps (Argo CD, Fleet) il repository è la sorgente di verità. Un template che usa `now`, `randAlphaNum` o tag `:latest` produce diff continui e impedisce di capire se un cluster è allineato o in drift.

## Buone pratiche

- Separare `values.yaml` (default sicuri) dagli override per ambiente (`values-staging.yaml`, `values-prod.yaml`).
- Non inserire mai segreti in `values.yaml`: usare `existingSecret`, External Secrets Operator o Secret gestiti dal cloud.
- Verificare sempre `helm template` (o il render in-process di Infrastructure Studio) prima di proporre un rilascio.

## Autovalutazione

1. Perché `tag: latest` compromette sia il rollback sia la riproducibilità?
2. Come si gestiscono le credenziali in un chart versionato su Git?

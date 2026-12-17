---
id: term-drift
kind: term
title: "Drift"
aliases: ["configuration drift", "deriva della configurazione"]
tech: ["terraform", "kubernetes", "iac"]
tags: ["iac", "gitops"]
links: ["term-infrastructure-as-code"]
sources:
  - title: "HashiCorp docs — Manage resource drift"
    url: https://developer.hashicorp.com/terraform/tutorials/state/resource-drift
last_reviewed: 2026-12-17
---

Differenza fra lo stato dichiarato di un'infrastruttura (codice Terraform, manifest in Git) e lo stato reale, causata da modifiche manuali, automatismi esterni o rilasci non tracciati.

## Esempio

Qualcuno apre a mano una porta nel security group dalla console AWS: il prossimo `terraform plan` mostra una modifica in-place che chiuderebbe la porta, e il team scopre la modifica solo allora.

## Rilevanza operativa

Il drift rende inaffidabili piani e rollback. Si rileva con `terraform plan` periodici, con il confronto di GitOps (Argo CD *OutOfSync*) o con il discovery di Stratum. Si corregge riportando il cambiamento nel codice oppure annullandolo, mai ignorandolo.

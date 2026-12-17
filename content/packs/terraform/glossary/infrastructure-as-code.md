---
id: term-infrastructure-as-code
kind: term
title: "Infrastructure as Code"
aliases: ["IaC", "infrastruttura come codice"]
tech: ["terraform", "helm", "kubernetes"]
tags: ["iac", "gitops"]
links: ["term-drift", "term-idempotenza", "UNI-HELM-001"]
sources:
  - title: "HashiCorp docs — What is Infrastructure as Code with Terraform?"
    url: https://developer.hashicorp.com/terraform/tutorials/aws-get-started/infrastructure-as-code
last_reviewed: 2026-12-17
---

Gestione dell'infrastruttura tramite file dichiarativi versionati (Terraform, Helm, manifest Kubernetes), applicati da strumenti che confrontano lo stato desiderato con quello reale.

## Esempio

Una VPC, un cluster EKS e i suoi node group descritti in moduli Terraform: ogni modifica passa da una pull request con il `terraform plan` allegato e viene applicata dalla pipeline.

## Rilevanza operativa

Rende l'infrastruttura riproducibile, revisionabile e ricostruibile dopo un disastro. Funziona solo se tutte le modifiche passano dal codice (altrimenti drift), se lo state è protetto e bloccato durante l'apply e se i piani vengono letti prima di essere applicati.

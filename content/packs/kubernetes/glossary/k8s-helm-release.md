---
id: term-k8s-helm-release
kind: term
title: "Release Helm"
aliases: ["Helm release"]
tech: ["kubernetes"]
tags: ["release", "helm"]
links: ["k8s-helm-gitops"]
sources:
  - title: "Helm — Using Helm"
    url: https://helm.sh/docs/intro/using_helm/
last_reviewed: 2026-12-17
---

Un'installazione di un chart Helm in un namespace, con i suoi values e una cronologia di revisioni usata da upgrade e rollback.

## Esempio

La release `orders` nel namespace `shop`, revisione 12, installata dal chart `orders` versione 3.4.1.

## Rilevanza operativa

`helm rollback` ripristina i manifest di una revisione, non i dati né le risorse create fuori dal chart.

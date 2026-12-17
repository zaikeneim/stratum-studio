---
id: term-k8s-configmap
kind: term
title: "ConfigMap"
tech: ["kubernetes"]
tags: ["configuration"]
links: ["k8s-configmap-secret"]
sources:
  - title: "Kubernetes docs — ConfigMaps"
    url: https://kubernetes.io/docs/concepts/configuration/configmap/
last_reviewed: 2026-12-17
---

Oggetto per dati di configurazione non sensibili, usati dai Pod come variabili d'ambiente o file. Massimo 1 MiB.

## Esempio

Una ConfigMap `orders-config-v7` con il livello di log e un file `application.yaml`.

## Rilevanza operativa

Le variabili d'ambiente si leggono solo all'avvio del container; i file montati si aggiornano con un ritardo e non con subPath.

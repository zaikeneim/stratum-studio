---
id: term-eviction
kind: term
title: "Eviction"
aliases: ["espulsione del Pod", "node-pressure eviction"]
tech: ["kubernetes"]
tags: ["resources", "scheduling"]
links: ["term-oomkilled", "term-graceful-shutdown"]
sources:
  - title: "Kubernetes docs — Node-pressure Eviction"
    url: https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/
last_reviewed: 2026-12-17
---

Rimozione di un Pod da un nodo decisa da Kubernetes: per pressione sulle risorse del nodo (memoria, disco, PID) o tramite l'API di eviction, usata da `kubectl drain` e dagli autoscaler, che rispetta i PodDisruptionBudget.

## Esempio

Il disco del nodo si riempie di log e immagini: il kubelet segnala `DiskPressure` ed espelle per primi i Pod `BestEffort`, che vengono ricreati su altri nodi.

## Rilevanza operativa

I Pod senza `requests` sono i primi a essere espulsi. Requests realistiche, PodDisruptionBudget e più repliche su nodi diversi rendono le eviction innocue. Un'eviction frequente indica nodi sottodimensionati o volumi effimeri fuori controllo.

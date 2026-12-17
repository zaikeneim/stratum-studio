---
id: term-k8s-kube-apiserver
kind: term
title: "kube-apiserver"
aliases: ["API server"]
tech: ["kubernetes"]
tags: ["architecture", "security"]
links: ["k8s-control-plane"]
sources:
  - title: "Kubernetes docs — kube-apiserver"
    url: https://kubernetes.io/docs/concepts/overview/components/#kube-apiserver
last_reviewed: 2026-12-17
---

Il componente che espone l'API di Kubernetes. Ogni lettura e scrittura passa da qui, con autenticazione, autorizzazione e admission control; è l'unico a parlare con etcd.

## Esempio

`kubectl apply` invia il manifest all'API server, che lo valida, applica i webhook di admission e lo salva in etcd.

## Rilevanza operativa

La sua salute si legge da `/readyz` e `/livez`. Latenza ed errori dell'API server rallentano controller, rilasci e autoscaling.

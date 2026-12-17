---
id: term-oomkilled
kind: term
title: "OOMKilled"
aliases: ["out of memory killed", "exit code 137"]
tech: ["kubernetes", "linux"]
tags: ["memory", "resources"]
links: ["UNI-K8S-002", "term-eviction", "term-crashloopbackoff"]
sources:
  - title: "Kubernetes docs — Resource Management for Pods and Containers"
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
last_reviewed: 2026-12-17
---

Terminazione di un container da parte del kernel perché ha superato il proprio limite di memoria (cgroup). Kubernetes lo riporta come `reason: OOMKilled` con codice di uscita 137.

## Esempio

Una JVM con `-Xmx` uguale al limite del container: heap più metaspace, thread e buffer nativi superano il limite e il kernel uccide il processo durante i picchi.

## Rilevanza operativa

Alzare il limite non basta se la memoria cresce senza fine (leak). Va dimensionata la memoria con misure reali, impostata la runtime (JVM, Node.js) in proporzione al limite e controllata la QoS del Pod. È diverso dall'eviction, decisa dal kubelet quando il nodo è sotto pressione.

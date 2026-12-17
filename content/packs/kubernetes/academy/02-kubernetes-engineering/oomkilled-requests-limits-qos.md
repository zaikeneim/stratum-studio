---
id: k8s-oomkilled-requests-limits-qos
kind: lesson
title: OOMKilled, requests/limits e classi QoS
track: track-02
order: 2
level: base
tech: [kubernetes]
tags: [oomkilled, memory, qos, resources]
links: [UNI-K8S-002]
sources:
  - title: Kubernetes docs — Resource Management for Pods and Containers
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
---

## Perché un container termina con Exit Code 137

Quando il consumo di memoria RSS + page cache anonima di un container supera il limite del suo cgroup (`resources.limits.memory`), il kernel Linux invoca l'OOM killer e invia `SIGKILL` (exit code `137`). Kubernetes mostra `OOMKilled` nell'ultimo stato del container.

## Classi QoS

| Classe | Condizione | Priorità di eviction |
|---|---|---|
| `Guaranteed` | `requests == limits` per CPU e memoria su ogni container | Ultima |
| `Burstable` | Almeno un request o limit impostato, ma non uguali | Intermedia |
| `BestEffort` | Nessun request né limit | Prima |

## Regole operative

- Non impostare `limits.memory` sotto il picco reale osservato in carico più margine del runtime (JVM heap + metaspace + native, Node.js `--max-old-space-size`).
- La CPU è comprimibile (throttling), la memoria no (terminazione immediata).
- Vedi la procedura completa in UNI-K8S-002 e il laboratorio *OOMKilled* in Engineering Lab.

## Autovalutazione

1. Perché il limite di memoria di un container JVM deve essere maggiore di `-Xmx`?
2. Quale classe QoS conviene assegnare a un servizio critico stateful?

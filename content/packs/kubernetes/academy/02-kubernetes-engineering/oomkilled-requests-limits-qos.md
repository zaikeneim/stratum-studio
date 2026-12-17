---
id: k8s-oomkilled-requests-limits-qos
kind: lesson
title: OOMKilled, requests/limits e classi QoS
track: track-02
order: 2
level: base
skill_level: L3
diataxis: troubleshooting
objectives:
  - Spiegare perché un container termina con exit code 137 e stato OOMKilled
  - Riconoscere la classe QoS di un Pod da requests e limits
  - Dimensionare limits.memory sul picco reale del runtime
quiz:
  - question: Un container termina con exit code 137 e stato OOMKilled. Cosa è successo?
    options:
      - Ha superato il limite di CPU ed è stato terminato
      - Ha superato resources.limits.memory e il kernel gli ha inviato SIGKILL
      - La liveness probe è fallita
      - Il nodo è stato svuotato con kubectl drain
    answer: 1
    explanation: Superato il limite di memoria del cgroup, l'OOM killer invia SIGKILL (137 = 128 + 9). La CPU invece è comprimibile, oltre il limite il container viene rallentato (throttling), non terminato.
  - question: Quale classe QoS ha un Pod in cui ogni container ha requests uguali ai limits per CPU e memoria?
    options:
      - Guaranteed
      - Burstable
      - BestEffort
    answer: 0
    explanation: requests uguali ai limits su ogni container danno la classe Guaranteed, l'ultima a subire eviction quando il nodo è sotto pressione.
  - question: Perché il limite di memoria di un container JVM deve essere maggiore di -Xmx?
    options:
      - Perché nei container -Xmx viene ignorato
      - Perché la JVM usa memoria anche fuori dall'heap, per esempio metaspace e memoria nativa
      - Perché Kubernetes riserva metà del limite al sistema
      - Non serve, un limite uguale a -Xmx è sufficiente
    answer: 1
    explanation: -Xmx limita solo l'heap. Metaspace, stack dei thread e memoria nativa si aggiungono, quindi un limite uguale a -Xmx porta all'OOMKilled sotto carico.
last_reviewed: 2026-12-17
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

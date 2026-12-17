---
id: k8s-oomkilled-requests-limits-qos
kind: lesson
title: "Requests, limits, QoS e OOMKilled"
track: track-02
order: 10
level: base
skill_level: L3
diataxis: troubleshooting
prerequisites: [k8s-pod-deployment-rollout]
objectives:
  - Spiegare perché un container termina con exit code 137 e stato OOMKilled
  - Riconoscere la classe QoS di un Pod da requests e limits
  - Dimensionare limits.memory sul picco reale del runtime
compatible_versions:
  - "Kubernetes 1.25+"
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
    explanation: "-Xmx limita solo l'heap. Metaspace, stack dei thread e memoria nativa si aggiungono, quindi un limite uguale a -Xmx porta all'OOMKilled sotto carico."
last_reviewed: 2026-12-17
tech: [kubernetes]
tags: [oomkilled, memory, qos, resources, requests, limits]
links: [UNI-K8S-002, term-oomkilled, term-throttling, term-eviction]
sources:
  - title: Kubernetes docs — Configure Quality of Service for Pods
    url: https://kubernetes.io/docs/tasks/configure-pod-container/quality-service-pod/
  - title: Kubernetes docs — Node-pressure Eviction
    url: https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/
  - title: Kubernetes docs — Resource Management for Pods and Containers
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
---

## Concetti

- **requests**: le risorse che lo scheduler riserva al container. Decidono su quale nodo il Pod può andare e, per la CPU, la quota garantita sotto contesa.
- **limits**: il massimo consentito. Oltre il limite di CPU il container viene rallentato (throttling); oltre il limite di memoria viene terminato.
- **OOMKilled**: terminazione di un container da parte dell'OOM killer del kernel perché ha superato il limite di memoria del suo cgroup. Exit code `137` (128 + 9, SIGKILL).
- **Classi QoS**: derivate da requests e limits, decidono l'ordine di espulsione quando il nodo è sotto pressione.

| Classe | Condizione | Priorità di eviction |
|---|---|---|
| `Guaranteed` | `requests == limits` per CPU e memoria su ogni container | Ultima |
| `Burstable` | Almeno un request o limit impostato, ma non uguali | Intermedia |
| `BestEffort` | Nessun request né limit | Prima |

## Come funziona

La CPU è **comprimibile**: un container che vuole più del limite viene rallentato, non ucciso. La memoria **non lo è**: quando l'uso del cgroup supera `resources.limits.memory`, il kernel termina un processo del container e Kubernetes mostra `OOMKilled` nell'ultimo stato.

Diverso è l'**eviction del nodo**: quando la memoria disponibile del nodo scende sotto la soglia del kubelet, il kubelet espelle Pod interi, a partire da BestEffort e dai Burstable che superano le requests. Un Pod espulso ha stato `Failed` con motivo `Evicted`, non OOMKilled.

Le requests troppo basse fanno affollare i nodi; troppo alte sprecano capacità e bloccano lo scheduling. Vanno ricavate dal consumo osservato sotto carico reale.

## Diagramma

```
memoria del container > limits.memory  -> OOM killer -> SIGKILL (137) -> OOMKilled -> restart
memoria del nodo < soglia del kubelet  -> eviction: BestEffort, poi Burstable oltre requests
CPU del container > limits.cpu         -> throttling (latenza), nessuna terminazione
```

## Esempio

```
resources:
  requests:
    cpu: 500m
    memory: 768Mi
  limits:
    memory: 1Gi
```

Per un servizio JVM con `-Xmx512m`, il limite di 1Gi lascia spazio a metaspace, stack dei thread e memoria nativa. L'assenza di un limite di CPU evita il throttling; è una scelta da valutare con la politica del cluster.

## Comandi

```
kubectl describe pod NOME -n NS
kubectl get pod NOME -n NS -o jsonpath='{.status.containerStatuses[*].lastState.terminated}'
kubectl top pod NOME -n NS --containers
kubectl get pod NOME -n NS -o jsonpath='{.status.qosClass}'
kubectl describe node NOME_NODO
```

La procedura completa è UNI-K8S-002, con il laboratorio *OOMKilled* in Engineering Lab.

## Errori comuni

- Impostare `limits.memory` sotto il picco reale osservato in carico più il margine del runtime (JVM heap + metaspace + native, Node.js `--max-old-space-size`).
- Confondere OOMKilled (limite del container) ed Evicted (pressione del nodo).
- Lasciare i Pod critici in BestEffort.
- Leggere un `kubectl top` istantaneo come dimensionamento: servono i picchi su un periodo rappresentativo.

## Caso realistico

Dopo l'aggiornamento della JVM un servizio va in OOMKilled ogni pomeriggio, nel picco di traffico. `-Xmx` è rimasto 512m e il limite 600Mi: la nuova versione usa più memoria nativa e il margine non basta. L'aumento del limite a 1Gi, verificato con le metriche di memoria su una settimana, elimina i riavvii; la classe del servizio resta Burstable con requests misurate.

## Esercitazione

1. Avvia il laboratorio *OOMKilled* o un Pod che alloca memoria oltre il limite.
2. Osserva `lastState.terminated` con motivo ed exit code.
3. Modifica requests e limits per ottenere le tre classi QoS e verifica `qosClass`.
4. Registra il risultato come report di laboratorio nel workspace.

## Criteri di successo

- Sai distinguere dagli stati del Pod un OOMKilled da un'eviction.
- Sai prevedere la classe QoS dato un blocco `resources`.
- Il limite di memoria scelto per un servizio è motivato da un consumo misurato.

## Autovalutazione

1. Perché il limite di memoria di un container JVM deve essere maggiore di `-Xmx`?
2. Quale classe QoS conviene assegnare a un servizio critico stateful?
3. Perché la CPU oltre il limite non causa la terminazione del container?

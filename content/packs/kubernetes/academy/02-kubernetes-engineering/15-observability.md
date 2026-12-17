---
id: k8s-observability
kind: lesson
title: "Observability di un cluster Kubernetes: metriche, log ed eventi"
track: track-02
order: 15
level: intermedio
skill_level: L3
diataxis: production-readiness
tech: [kubernetes]
tags: [observability, metrics, logs, events, prometheus, kube-state-metrics]
prerequisites: [k8s-worker-node]
links: [term-k8s-kube-state-metrics, term-sli, term-slo]
objectives:
  - Distinguere le fonti di dati di un cluster (metriche delle risorse, stato degli oggetti, log, eventi)
  - Impostare la raccolta in modo che i dati sopravvivano ai Pod e agli eventi effimeri
  - Scegliere i segnali minimi per accorgersi dei problemi più comuni di un workload
compatible_versions:
  - "Kubernetes 1.25+"
quiz:
  - question: Perché metrics-server non basta per il monitoraggio di un cluster?
    options:
      - Perché non funziona con containerd
      - Perché fornisce solo l'utilizzo corrente di CPU e memoria per autoscaling e kubectl top, senza storico né stato degli oggetti
      - Perché è a pagamento
      - Perché misura solo i nodi
    answer: 1
    explanation: metrics-server alimenta l'API delle metriche per HPA e kubectl top e conserva solo valori recenti. Per storico, allarmi e stato degli oggetti servono un sistema di metriche (per esempio Prometheus) e kube-state-metrics.
  - question: Un Pod è stato espulso ieri notte e oggi kubectl get events non mostra nulla. Perché?
    options:
      - Gli eventi non vengono mai registrati per le espulsioni
      - Gli eventi sono conservati per poco tempo (un'ora per impostazione predefinita) e vanno raccolti all'esterno per indagini successive
      - Serve l'opzione --all
      - Gli eventi sono solo nei log del nodo
    answer: 1
    explanation: L'API server conserva gli eventi per un tempo breve (opzione event-ttl, default 1 ora). Per le analisi dopo un incidente bisogna esportarli in un sistema di log o di eventi.
sources:
  - title: Kubernetes docs — Logging Architecture
    url: https://kubernetes.io/docs/concepts/cluster-administration/logging/
  - title: Kubernetes docs — Metrics For Kubernetes System Components
    url: https://kubernetes.io/docs/concepts/cluster-administration/system-metrics/
  - title: Kubernetes docs — Resource metrics pipeline
    url: https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/
  - title: kube-state-metrics — repository ufficiale
    url: https://github.com/kubernetes/kube-state-metrics
last_reviewed: 2026-12-17
---

## Concetti

| Fonte | Cosa dice | Strumento tipico |
|---|---|---|
| Metriche delle risorse | consumo di CPU e memoria di Pod e nodi | metrics-server (corrente), cAdvisor via kubelet (storico con un sistema di metriche) |
| Stato degli oggetti | repliche desiderate e disponibili, restart, fasi dei Pod, condizioni dei nodi | kube-state-metrics |
| Metriche dei componenti | latenza ed errori di API server, scheduler, etcd, kubelet | endpoint `/metrics` dei componenti |
| Log | output dei container e dei componenti | raccolta dai nodi verso un archivio centrale |
| Eventi | cosa è successo agli oggetti (scheduling, pull, probe, espulsioni) | API degli eventi, esportati in un archivio |

## Come funziona

I container scrivono log su stdout e stderr; il runtime li salva sui nodi e li ruota. `kubectl logs` legge quei file: quando il Pod viene cancellato o i log ruotano, il contenuto non è più disponibile. Un agente di raccolta (di solito un DaemonSet) li invia a un archivio centrale con i metadati di namespace, Pod e container.

Gli eventi sono oggetti con vita breve: utilissimi durante un incidente, persi poco dopo se non esportati.

Le metriche servono per gli allarmi: per un workload, i segnali minimi sono errori e latenza dal punto di vista dei client (SLI), restart dei container, Pod non pronti rispetto alle repliche desiderate, throttling della CPU, memoria vicina al limite e capacità residua dei nodi.

## Diagramma

```
container stdout/stderr -> file sul nodo -> agente DaemonSet -> archivio log
kubelet/cAdvisor ----------> sistema di metriche (Prometheus) -> allarmi, dashboard
kube-state-metrics --------^
eventi API (TTL breve) ----> esportatore -> archivio eventi
metrics-server ------------> HPA, kubectl top (solo valori correnti)
```

## Esempio

Regole di allarme di base, in sintassi Prometheus, per un namespace (le metriche vengono da kube-state-metrics e cAdvisor):

```
# Pod che si riavviano spesso
increase(kube_pod_container_status_restarts_total{namespace="shop"}[30m]) > 3

# Deployment con meno repliche disponibili del desiderato da 10 minuti
kube_deployment_status_replicas_available{namespace="shop"}
  < kube_deployment_spec_replicas{namespace="shop"}
```

La seconda va valutata con una durata (`for: 10m`) per non segnalare i normali rollout.

## Comandi

```
kubectl top nodes
kubectl top pods -n NS --containers
kubectl get events -n NS --sort-by=.lastTimestamp
kubectl logs deploy/NOME -n NS --since=15m
kubectl logs NOME -n NS --previous
kubectl get --raw /metrics | head
```

## Errori comuni

- Usare metrics-server come sistema di monitoraggio.
- Contare su `kubectl logs` per indagini su Pod già sostituiti.
- Non esportare gli eventi e perdere la storia di un incidente notturno.
- Allarmi solo su CPU e memoria, senza errori e latenza visti dai client.
- Log non strutturati o senza identificativi di richiesta, impossibili da correlare fra servizi.

## Caso realistico

Un servizio degrada per 20 minuti durante la notte; al mattino i Pod coinvolti sono stati sostituiti, gli eventi sono scaduti e `kubectl logs` non ha nulla. L'analisi è possibile solo perché i log erano raccolti centralmente e i restart erano registrati da kube-state-metrics: emergono OOMKilled ripetuti dopo un job di import. Senza archivio esterno l'incidente sarebbe stato "non riproducibile".

## Esercitazione

1. Verifica quali fonti del cluster di laboratorio sono raccolte fuori dal cluster (metriche, log, eventi) e per quanto tempo.
2. Crea un Pod che termina con errore, cancellalo e prova a recuperarne log ed eventi dopo un'ora.
3. Scrivi una regola di allarme per i restart e una per le repliche non disponibili, con una durata adatta.

## Criteri di successo

- Sai dire dove trovare log ed eventi di un Pod che non esiste più.
- Gli allarmi dell'esercitazione non scattano durante un normale rollout.
- Distingui metriche di consumo, di stato e dal punto di vista del client.

## Autovalutazione

1. Che differenza c'è fra metrics-server e kube-state-metrics?
2. Perché gli eventi vanno esportati?
3. Quali segnali minimi metti in allarme per un servizio web su Kubernetes?

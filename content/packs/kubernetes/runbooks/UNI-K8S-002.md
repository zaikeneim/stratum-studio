---
id: "UNI-K8S-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "CrashLoopBackOff e OOMKilled"
domain: "kubernetes/workloads"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Kubernetes 1.27+"]
tech: ["kubernetes"]
tags: ["crashloopbackoff", "oomkilled", "restart"]
permissions: ["get, list su pods, events, deployments nel namespace", "get su pods/log"]
prerequisites: ["kubectl configurato sul contesto corretto"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "Kubernetes docs — Debug Running Pods", "url": "https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/"}, {"title": "Kubernetes docs — Resource Management for Pods and Containers", "url": "https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/"}]
decision_tree: {"title": "Pod in restart", "start": "reason", "nodes": [{"id": "reason", "question": "Quale motivo riporta lastState.terminated del container?", "command": "k8s-pods-diagnostics", "answers": [{"label": "OOMKilled", "next": "oom"}, {"label": "Error (exit code diverso da 0)", "next": "logs"}, {"label": "Completed", "outcome": "Il processo termina normalmente: il comando del container non resta in esecuzione. Correggere command/args o usare un Job."}]}, {"id": "oom", "question": "Il consumo di memoria cresce fino al limit a ogni avvio?", "command": "k8s-resources", "answers": [{"label": "Sì, gradualmente", "outcome": "Possibile memory leak o cache non limitata: analizzare l'applicazione prima di alzare il limit."}, {"label": "Sì, subito all'avvio", "outcome": "Limit inferiore al fabbisogno minimo: alzare il limit dopo averlo misurato in staging; per JVM e Node.js allineare heap massimo e limit."}]}, {"id": "logs", "question": "I log del container precedente mostrano un errore di avvio?", "command": "k8s-logs", "answers": [{"label": "Configurazione mancante o errata", "outcome": "Verificare ConfigMap, Secret referenziati e variabili d'ambiente del Deployment."}, {"label": "Dipendenza irraggiungibile", "outcome": "Verificare raggiungibilità di database e broker; valutare retry con backoff all'avvio invece del crash."}, {"label": "Nessun log", "next": "probe"}]}, {"id": "probe", "question": "Gli eventi mostrano liveness probe fallite prima del restart?", "command": "k8s-pods-diagnostics", "answers": [{"label": "Sì", "outcome": "Liveness troppo aggressiva o applicazione lenta ad avviarsi: usare una startupProbe o aumentare initialDelaySeconds/failureThreshold."}, {"label": "No", "outcome": "Verificare immagine, entrypoint e permessi del filesystem (securityContext, readOnlyRootFilesystem)."}]}]}
---

## Scopo

Capire perché un container riavvia in ciclo e distinguere crash applicativo, memoria insufficiente e probe errate.

## Quando usarla

Un Pod è in `CrashLoopBackOff` o il contatore `RESTARTS` cresce.

## Checklist preliminare

- [ ] Contesto e namespace corretti.
- [ ] Ultimo rilascio o modifica di configurazione noto.

## Procedura

1. Stato e motivo dell'ultima terminazione.

```
kubectl get pod <pod> -n <ns> -o jsonpath='{.status.containerStatuses[*].lastState.terminated}'
kubectl describe pod <pod> -n <ns>
```

2. Log del container che è terminato.

```
kubectl logs <pod> -n <ns> -c <container> --previous --tail=200
```

3. Requests e limits a confronto con il consumo.

```
kubectl get pod <pod> -n <ns> -o jsonpath='{.spec.containers[*].resources}'
kubectl top pod <pod> -n <ns> --containers
```

4. Cronologia dei rilasci, per correlare l'inizio con una modifica.

```
kubectl rollout history deployment/<deployment> -n <ns>
```

## Output atteso e interpretazione

- `reason: OOMKilled`, exit code 137: superato il limit di memoria.
- Exit code 1 o altro con log di errore: crash applicativo.
- Eventi `Liveness probe failed` seguiti da `Killing`: probe che uccide un'applicazione viva ma lenta.
- `kubectl top` richiede metrics-server: se manca, usare le metriche del sistema di monitoraggio.

## Errori frequenti

- Alzare il limit di memoria senza capire la causa.
- Leggere i log del container corrente invece di `--previous`.
- Usare la stessa probe per liveness e readiness.

## Verifiche finali e criteri di successo

- [ ] Il contatore dei restart non cresce per almeno 15 minuti.
- [ ] Il Pod è `READY` e serve traffico.

## Rollback

Diagnostica senza modifiche. Se la causa è un rilascio recente, vedere UNI-K8S-003 per il rollback.

## Escalation

Team applicativo per errori del codice; platform team se il nodo è sotto pressione di memoria (`MemoryPressure`) o se l'eviction riguarda più workload.

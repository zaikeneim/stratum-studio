---
id: RUN-K8S-024
kind: procedure
title: Diagnosi di un container OOMKilled
domain: kubernetes/workloads
category: diagnosis
risk: read-only
environments: [lab, dev, staging, prod]
validation: draft
version: 0.1.0
prerequisites:
  - Accesso RBAC in lettura al namespace (get, list su pods, events; pods/log)
  - kubectl configurato sul contesto corretto
rollback: Non richiesto, procedura solo diagnostica.
tech: [kubernetes]
tags: [oom, memoria, crashloop, triage]
sources:
  - title: Kubernetes docs — Assign Memory Resources to Containers and Pods
    url: https://kubernetes.io/docs/tasks/configure-pod-container/assign-memory-resource/
  - title: Kubernetes docs — Resource Management for Pods and Containers
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
---

## Obiettivo

Stabilire se i riavvii di un container dipendono dal limite di memoria e raccogliere i dati per decidere tra limite, configurazione e codice.

## Procedura

Sostituire `NS`, `LABEL` e `DEPLOYMENT` con i valori reali.

1. Pod, numero di riavvii e stato (`CrashLoopBackOff`, `OOMKilled`).

```
kubectl get pods -n NS -l LABEL -o wide
```

2. Motivo e codice dell'ultima terminazione: `OOMKilled` con codice 137 indica il limite del container.

```
kubectl get pods -n NS -l LABEL -o jsonpath="{range .items[*]}{.metadata.name}{'\t'}{.status.containerStatuses[0].restartCount}{'\t'}{.status.containerStatuses[0].lastState.terminated.reason}{'\n'}{end}"
```

3. Limiti e richieste effettivi, eventi del Pod.

```
kubectl describe pods -n NS -l LABEL
```

4. Log del container terminato: cosa stava facendo prima di essere ucciso. Con il selettore si vedono tutti i Pod: durante un rolling update `deployment/…` può scegliere il Pod sano, che non ha un container precedente.

```
kubectl logs -n NS -l LABEL --previous --prefix --tail=200 --ignore-errors
```

5. Cambi recenti di configurazione o di immagine.

```
kubectl rollout history deployment/DEPLOYMENT -n NS
kubectl get events -n NS --sort-by=.lastTimestamp
```

## Interpretazione

| Osservazione | Causa probabile |
|---|---|
| `OOMKilled`, codice 137, subito dopo un cambio di configurazione | il nuovo carico non sta nel limite |
| `OOMKilled` dopo ore di funzionamento | crescita della memoria (leak, cache senza limite) |
| Codice 137 senza `OOMKilled` | terminazione esterna (probe di liveness, eviction, kill manuale) |
| Pod `Evicted` con `MemoryPressure` sul nodo | memoria del nodo esaurita: rivedere requests e capacità |

## Escalation

Alzare il limite è una modifica di configurazione da fare con il processo di rilascio, non a mano in produzione. Se il consumo cresce senza un cambio di carico, coinvolgere il team applicativo con i dati raccolti.

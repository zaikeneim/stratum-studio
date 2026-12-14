---
id: RUN-K8S-023
kind: procedure
title: Diagnosi di un errore HTTP 503
domain: kubernetes/networking
category: triage
risk: read-only
environments: [lab, dev, staging, prod]
validation: draft
version: 0.1.0
prerequisites:
  - Accesso RBAC in lettura al namespace (get, list su pods, services, endpointslices, ingresses, events; pods/log)
  - kubectl configurato sul contesto corretto
rollback: Non richiesto, procedura solo diagnostica.
tech: [kubernetes]
tags: ["503", networking, triage, ingress]
links: [k8s-service-endpointslice-readiness]
sources:
  - title: Kubernetes docs — Debug Services
    url: https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/
  - title: Kubernetes docs — EndpointSlices
    url: https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/
---

## Obiettivo

Identificare quale componente della catena Ingress → Service → EndpointSlice → Pod non riesce a servire la richiesta.

## Procedura

Sostituire `NS`, `SERVICE`, `INGRESS` e `DEPLOYMENT` con i valori reali.

1. Verificare il contesto: un errore qui rende inutili tutti i passi successivi.

```
kubectl config current-context
```

2. Stato dei Pod: devono essere `Running` e `READY` n/n.

```
kubectl get pods -n NS -o wide
```

3. Service: selector e porte.

```
kubectl get svc SERVICE -n NS -o yaml
```

4. Endpoint del Service. Zero endpoint pronti significa che il traffico non ha destinazione.

```
kubectl get endpointslices -n NS -l kubernetes.io/service-name=SERVICE -o yaml
```

5. Ingress: backend, porte, eventi del controller.

```
kubectl describe ingress INGRESS -n NS
```

6. Eventi recenti del namespace, ordinati per tempo.

```
kubectl get events -n NS --sort-by=.lastTimestamp
```

7. Log applicativi, anche del container precedente se ha riavviato.

```
kubectl logs deployment/DEPLOYMENT -n NS --tail=200
kubectl logs deployment/DEPLOYMENT -n NS --previous --tail=200
```

## Interpretazione

| Osservazione | Causa probabile |
|---|---|
| Pod `Running` ma `READY 0/1` | readiness probe fallita |
| EndpointSlice vuota con Pod pronti | `selector` del Service errato |
| Endpoint pronti, connessione rifiutata | `targetPort` errata, app in ascolto su altra porta |
| Errori backend nell'Ingress | nome Service o porta errati nell'Ingress |
| Restart in crescita, `OOMKilled` | memoria insufficiente, vedere limits |

## Escalation

Se tutti gli anelli risultano sani e il 503 persiste, il problema è a monte del cluster (load balancer, DNS, WAF): coinvolgere chi gestisce la rete perimetrale.

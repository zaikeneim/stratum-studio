---
id: "UNI-K8S-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "HTTP 503 da un servizio su Kubernetes"
domain: "kubernetes/networking"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Kubernetes 1.27+"]
tech: ["kubernetes"]
tags: ["503", "ingress", "service", "endpointslice"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events, networkpolicies nel namespace", "get su pods/log"]
prerequisites: ["kubectl configurato sul contesto del cluster interessato"]
rollback: "Non applicabile: procedura solo diagnostica."
sources: [{"title": "Kubernetes docs — Debug Services", "url": "https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/"}, {"title": "Kubernetes docs — EndpointSlices", "url": "https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/"}, {"title": "Kubernetes docs — Configure Liveness, Readiness and Startup Probes", "url": "https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/"}]
decision_tree: {"title": "HTTP 503", "start": "ingress", "nodes": [{"id": "ingress", "question": "L'Ingress (o il load balancer) risponde e registra la richiesta?", "hint": "Controllare i log del controller Ingress e gli eventi dell'Ingress.", "answers": [{"label": "No", "outcome": "Problema a monte del cluster: DNS, load balancer, certificato o controller Ingress. Verificare il record DNS e lo stato del controller."}, {"label": "Sì", "next": "service"}]}, {"id": "service", "question": "Il backend dell'Ingress punta a un Service e una porta esistenti?", "command": "k8s-service-endpoints", "answers": [{"label": "No", "outcome": "Correggere nome del Service o porta nel backend dell'Ingress."}, {"label": "Sì", "next": "endpoints"}]}, {"id": "endpoints", "question": "L'EndpointSlice del Service contiene endpoint con ready=true?", "command": "k8s-service-endpoints", "answers": [{"label": "Nessun endpoint", "next": "selector"}, {"label": "Endpoint presenti ma non pronti", "next": "probe"}, {"label": "Endpoint pronti", "next": "port"}]}, {"id": "selector", "question": "Il selector del Service corrisponde alle label dei Pod?", "command": "k8s-workload-status", "answers": [{"label": "No", "outcome": "Selector errato: allineare selector del Service e label del template del Deployment."}, {"label": "Sì, ma non ci sono Pod", "outcome": "Workload scalato a zero o Pod non schedulati: vedere eventi del ReplicaSet e del namespace."}]}, {"id": "probe", "question": "La readiness probe fallisce negli eventi del Pod?", "command": "k8s-pods-diagnostics", "answers": [{"label": "Sì", "outcome": "Readiness fallita: verificare path, porta e timeout della probe e le dipendenze che l'applicazione controlla all'avvio."}, {"label": "No, il Pod riavvia", "outcome": "Pod in restart: seguire UNI-K8S-002 (CrashLoopBackOff e OOMKilled)."}]}, {"id": "port", "question": "targetPort del Service coincide con la porta su cui l'applicazione ascolta?", "command": "k8s-logs", "answers": [{"label": "No", "outcome": "targetPort errata: correggere il Service o la porta del container."}, {"label": "Sì", "next": "netpol"}]}, {"id": "netpol", "question": "Una NetworkPolicy blocca il traffico dal controller Ingress ai Pod?", "command": "k8s-network-policies", "answers": [{"label": "Sì", "outcome": "Aggiungere una regola ingress che ammetta il namespace del controller."}, {"label": "No", "outcome": "Catena del cluster sana: analizzare i log applicativi e le dipendenze a valle (database, broker) dell'applicazione."}]}]}
---

## Scopo

Individuare quale anello della catena Ingress → Service → EndpointSlice → Pod non riesce a servire le richieste.

## Quando usarla

Gli utenti o i controlli sintetici ricevono 503 Service Unavailable da un'applicazione esposta tramite Ingress o Service.

## Checklist preliminare

- [ ] Contesto kubectl corretto (`kubectl config current-context`).
- [ ] Namespace, Service e Ingress identificati.
- [ ] Orario di inizio del problema annotato.

## Procedura

1. Stato dei Pod: devono essere `Running` e `READY` n/n.

```
kubectl get pods -n <ns> -l <selector> -o wide
```

2. Service: selector e porte.

```
kubectl get service <service> -n <ns> -o yaml
```

3. Endpoint pronti del Service.

```
kubectl get endpointslices -n <ns> -l kubernetes.io/service-name=<service> -o wide
```

4. Ingress e relativi eventi.

```
kubectl describe ingress <ingress> -n <ns>
```

5. Eventi recenti del namespace.

```
kubectl get events -n <ns> --sort-by=.lastTimestamp
```

6. Log applicativi, anche del container precedente.

```
kubectl logs deployment/<deployment> -n <ns> --tail=200
kubectl logs deployment/<deployment> -n <ns> --previous --tail=200
```

## Output atteso e interpretazione

| Osservazione | Causa probabile |
|---|---|
| Pod `Running`, `READY 0/1` | readiness probe fallita |
| EndpointSlice vuota con Pod pronti | selector del Service errato |
| Endpoint pronti, connessione rifiutata | targetPort errata |
| Errori di backend nell'Ingress | nome o porta del Service errati |
| Restart in crescita | vedere UNI-K8S-002 |

## Errori frequenti

- Lavorare sul contesto kubectl sbagliato.
- Confondere `port` e `targetPort` del Service.
- Ignorare le NetworkPolicy quando il namespace del controller è diverso.

## Verifiche finali e criteri di successo

- [ ] La richiesta di prova restituisce il codice atteso.
- [ ] L'EndpointSlice mostra almeno un endpoint pronto per zona.
- [ ] Nessun nuovo evento di readiness fallita negli ultimi 10 minuti.

## Rollback

Procedura solo diagnostica: nessuna modifica da annullare. Le correzioni (Service, Ingress, probe) seguono il processo di change del progetto.

## Escalation

Se la catena del cluster è sana e il 503 persiste, coinvolgere chi gestisce rete perimetrale, DNS e load balancer; per errori applicativi, il team dell'applicazione.

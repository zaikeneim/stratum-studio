---
id: k8s-service-endpointslice-readiness
kind: lesson
title: Service, EndpointSlice e readiness
track: track-02
order: 1
level: base
skill_level: L3
diataxis: troubleshooting
objectives:
  - Ricostruire la catena client → Ingress → Service → EndpointSlice → Pod
  - Distinguere dagli endpoint se un 503 nasce da selector, probe o porte
  - Riconoscere gli anti-pattern delle readiness probe
compatible_versions:
  - "Kubernetes 1.21+ (EndpointSlice discovery.k8s.io/v1)"
quiz:
  - question: Un Service ha tre Pod Running ma la sua EndpointSlice non elenca alcun endpoint. Qual è la causa più probabile?
    options:
      - La readiness probe fallisce su tutti i Pod
      - Il selector del Service non corrisponde alle label dei Pod
      - La targetPort del Service è sbagliata
      - L'Ingress punta a una porta inesistente
    answer: 1
    explanation: Con un selector che non trova Pod l'EndpointSlice resta vuota. Una readiness probe che fallisce lascia gli endpoint presenti ma con ready false; una targetPort sbagliata lascia endpoint pronti e fa fallire le connessioni.
  - question: Cosa succede a un Pod la cui readiness probe fallisce?
    options:
      - Il kubelet riavvia il container
      - Resta nell'EndpointSlice con ready false e il Service non gli manda traffico
      - Viene spostato su un altro nodo
      - Riceve una quota ridotta di traffico
    answer: 1
    explanation: La readiness decide solo se il Pod riceve traffico. Il riavvio del container è l'effetto della liveness probe, non della readiness.
  - question: Perché una readiness probe che interroga il database può peggiorare un incidente?
    options:
      - Perché rallenta l'avvio del Pod
      - Perché se il database cade tutti i Pod escono insieme dal bilanciamento e il 503 diventa totale
      - Perché il kubelet non può raggiungere il database
      - Perché aumenta il consumo di memoria del Pod
    answer: 1
    explanation: Una dipendenza esterna in comune trasforma un guasto parziale in un'indisponibilità totale del Service. La readiness deve dire se il Pod stesso può servire richieste.
last_reviewed: 2026-12-17
tech: [kubernetes]
tags: [networking, service, probe, "503"]
links: [UNI-K8S-001, term-endpointslice]
sources:
  - title: Kubernetes docs — Service
    url: https://kubernetes.io/docs/concepts/services-networking/service/
  - title: Kubernetes docs — EndpointSlices
    url: https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/
  - title: Kubernetes docs — Configure Liveness, Readiness and Startup Probes
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
---

## Il problema

Un client chiama un'applicazione e riceve **503 Service Unavailable**. In Kubernetes la catena fra il client e il container ha diversi anelli, e il 503 arriva spesso da un anello intermedio che non trova nessun backend pronto, non dall'applicazione.

## La catena

```
client -> Ingress / Gateway -> Service -> EndpointSlice -> Pod (container)
```

- **Service**: nome e indirizzo stabili davanti a un insieme di Pod. Sceglie i Pod con un `selector` sulle label.
- **EndpointSlice**: oggetti gestiti dal control plane che elencano gli indirizzi dei Pod selezionati, con lo stato di ciascuno (`ready`, `serving`, `terminating`).
- **Readiness probe**: controllo eseguito dal kubelet. Finché fallisce, il Pod resta nell'EndpointSlice ma con `ready: false`, e il Service non gli manda traffico.

## Da dove nasce il 503

| Causa | Sintomo osservabile |
|---|---|
| `selector` del Service non corrisponde alle label dei Pod | EndpointSlice senza endpoint |
| Readiness probe fallisce su tutti i Pod | endpoint presenti ma tutti `ready: false` |
| `targetPort` sbagliata | endpoint pronti, connessioni rifiutate o timeout |
| Ingress punta a un Service o porta inesistente | errori nel controller Ingress, eventi sull'Ingress |
| Tutti i Pod in restart (CrashLoopBackOff, OOMKilled) | Pod non `Running`, restart count in crescita |

## Cosa guardare per primo

Gli endpoint. Se l'EndpointSlice del Service non ha indirizzi pronti, il problema sta prima del traffico: selector, probe o Pod. Se gli endpoint sono pronti, il problema sta su porte, Ingress o applicazione.

```
kubectl get endpointslices -n NS -l kubernetes.io/service-name=SERVICE -o wide
```

La procedura completa è in UNI-K8S-001.

## Anti-pattern

- Readiness probe che controlla dipendenze esterne (database, altre API): se la dipendenza cade, tutti i Pod escono dal bilanciamento insieme e il 503 diventa totale.
- Readiness e liveness identiche: un rallentamento temporaneo diventa una serie di restart.

## Autovalutazione

1. Un Service ha tre Pod `Running` ma l'EndpointSlice ne mostra zero. Quali due cause controlli?
2. Perché una readiness probe che interroga il database può peggiorare un incidente?
3. Endpoint pronti, 503 dall'Ingress: quale anello resta da verificare?

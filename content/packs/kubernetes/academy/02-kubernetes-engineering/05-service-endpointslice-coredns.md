---
id: k8s-service-endpointslice-readiness
kind: lesson
title: "Service, EndpointSlice, CoreDNS e readiness"
track: track-02
order: 5
level: base
skill_level: L3
diataxis: troubleshooting
prerequisites: [k8s-pod-deployment-rollout]
objectives:
  - Ricostruire la catena client → Ingress → Service → EndpointSlice → Pod
  - Distinguere dagli endpoint se un 503 nasce da selector, probe o porte
  - Riconoscere gli anti-pattern delle readiness probe
  - Risolvere i nomi dei Service con CoreDNS e riconoscere un guasto DNS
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
tags: [networking, service, endpointslice, coredns, dns, probe, "503"]
links: [UNI-K8S-001, term-endpointslice, term-k8s-service, term-k8s-coredns, term-readiness-probe]
sources:
  - title: Kubernetes docs — DNS for Services and Pods
    url: https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/
  - title: Kubernetes docs — Service
    url: https://kubernetes.io/docs/concepts/services-networking/service/
  - title: Kubernetes docs — EndpointSlices
    url: https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/
  - title: Kubernetes docs — Configure Liveness, Readiness and Startup Probes
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
---

## Concetti

Un client chiama un'applicazione e riceve **503 Service Unavailable**. In Kubernetes la catena fra il client e il container ha diversi anelli, e il 503 arriva spesso da un anello intermedio che non trova nessun backend pronto, non dall'applicazione.

- **Service**: nome e indirizzo stabili davanti a un insieme di Pod. Sceglie i Pod con un `selector` sulle label. Tipi principali: `ClusterIP` (interno), `NodePort`, `LoadBalancer`, e headless (`clusterIP: None`) per ottenere direttamente gli indirizzi dei Pod.
- **EndpointSlice**: oggetti gestiti dal control plane che elencano gli indirizzi dei Pod selezionati, con lo stato di ciascuno (`ready`, `serving`, `terminating`).
- **Readiness probe**: controllo eseguito dal kubelet. Finché fallisce, il Pod resta nell'EndpointSlice ma con `ready: false`, e il Service non gli manda traffico.
- **CoreDNS**: il DNS del cluster. Risolve `SERVICE.NAMESPACE.svc.cluster.local` nell'indirizzo del Service (o, per un Service headless, negli indirizzi dei Pod pronti).

## Come funziona

Il controller degli EndpointSlice osserva i Pod che corrispondono al selector del Service e ne pubblica indirizzi e stato. kube-proxy (o il CNI) programma su ogni nodo le regole che inoltrano il traffico diretto all'indirizzo del Service verso gli endpoint pronti.

Dentro un Pod il nome breve `orders` funziona nello stesso namespace grazie ai domini di ricerca di `resolv.conf`; da un altro namespace serve `orders.shop` o il nome completo. Se CoreDNS non risponde, le chiamate per nome falliscono anche se Service ed endpoint sono corretti.

| Causa | Sintomo osservabile |
|---|---|
| `selector` del Service non corrisponde alle label dei Pod | EndpointSlice senza endpoint |
| Readiness probe fallisce su tutti i Pod | endpoint presenti ma tutti `ready: false` |
| `targetPort` sbagliata | endpoint pronti, connessioni rifiutate o timeout |
| Ingress punta a un Service o porta inesistente | errori nel controller Ingress, eventi sull'Ingress |
| Tutti i Pod in restart (CrashLoopBackOff, OOMKilled) | Pod non `Running`, restart count in crescita |
| CoreDNS non raggiungibile o NetworkPolicy che blocca la porta 53 | errori di risoluzione, chiamate per IP funzionanti |

## Diagramma

```
client -> Ingress / Gateway -> Service -> EndpointSlice -> Pod (container)
             nome risolto da CoreDNS: orders.shop.svc.cluster.local
```

## Esempio

```
apiVersion: v1
kind: Service
metadata: { name: orders, namespace: shop }
spec:
  selector: { app: orders }
  ports:
    - { name: http, port: 80, targetPort: 8080 }
```

I Pod devono avere la label `app: orders` e ascoltare sulla porta 8080; se il container dichiara la porta con un nome, `targetPort` può riferire quel nome.

## Comandi

Gli endpoint per primi: se l'EndpointSlice del Service non ha indirizzi pronti, il problema sta prima del traffico (selector, probe o Pod); se gli endpoint sono pronti, sta su porte, Ingress o applicazione.

```
kubectl get endpointslices -n NS -l kubernetes.io/service-name=SERVICE -o wide
kubectl get pods -n NS -l app=orders --show-labels
kubectl describe service SERVICE -n NS
kubectl run dns-test -n NS --rm -it --image=busybox:1.36 --restart=Never -- nslookup SERVICE
```

La procedura completa è in UNI-K8S-001.

## Errori comuni

- Readiness probe che controlla dipendenze esterne (database, altre API): se la dipendenza cade, tutti i Pod escono dal bilanciamento insieme e il 503 diventa totale.
- Readiness e liveness identiche: un rallentamento temporaneo diventa una serie di restart.
- Cambiare le label dei Pod in un rilascio senza aggiornare il selector del Service.
- Usare il nome breve di un Service di un altro namespace.

## Caso realistico

Dopo un rilascio un'API risponde 503 a tutte le richieste. I Pod sono `Running`, ma l'EndpointSlice è vuota: il nuovo chart ha rinominato la label `app` in `app.kubernetes.io/name` e il selector del Service non è cambiato. Il rollback del chart ripristina il servizio; la correzione definitiva aggiorna insieme label e selector e aggiunge un controllo che fallisce il rilascio se un Service non ha endpoint pronti.

## Esercitazione

1. Distribuisci un Deployment e un Service come nell'esempio e verifica gli endpoint.
2. Cambia il selector del Service in un valore errato: osserva l'EndpointSlice vuota e la risposta del Service.
3. Ripristina il selector e rendi fallita la readiness di tutti i Pod: osserva gli endpoint `ready: false`.
4. Risolvi il nome del Service da un altro namespace con il nome breve e poi con `SERVICE.NS`.

## Criteri di successo

- Sai indicare per ogni causa della tabella il sintomo che la distingue.
- Diagnostichi il guasto dell'esercitazione dagli endpoint, prima di guardare l'applicazione.
- Sai spiegare quando un nome breve di Service si risolve e quando no.

## Autovalutazione

1. Un Service ha tre Pod `Running` ma l'EndpointSlice ne mostra zero. Quali due cause controlli?
2. Perché una readiness probe che interroga il database può peggiorare un incidente?
3. Endpoint pronti, 503 dall'Ingress: quale anello resta da verificare?

---
id: k8s-advanced-troubleshooting
kind: lesson
title: "Troubleshooting avanzato: metodo, debug dei Pod e dei nodi"
track: track-02
order: 17
level: avanzato
skill_level: L3
diataxis: troubleshooting
tech: [kubernetes]
tags: [troubleshooting, debug, ephemeral-containers, pending, crashloopbackoff, dns]
prerequisites: [k8s-worker-node, k8s-service-endpointslice-readiness, k8s-probes-graceful-shutdown]
links: [term-crashloopbackoff, term-oomkilled, term-k8s-coredns, UNI-K8S-001, UNI-K8S-002]
objectives:
  - Applicare un metodo dalla sintomatologia alla causa senza azioni distruttive
  - Diagnosticare i casi più comuni (Pending, ImagePullBackOff, CrashLoopBackOff, Service senza endpoint, DNS)
  - Usare container effimeri e debug di nodo per indagare senza modificare l'immagine
compatible_versions:
  - "Kubernetes 1.25+ (container effimeri stabili)"
quiz:
  - question: Un Pod è in ImagePullBackOff. Qual è il primo controllo?
    options:
      - Riavviare il nodo
      - Leggere gli eventi del Pod per il messaggio di errore del pull (immagine o tag inesistente, accesso negato al registro, rete)
      - Aumentare i limiti di memoria
      - Cancellare il Deployment
    answer: 1
    explanation: Il messaggio negli eventi distingue immagine inesistente, autenticazione mancante (imagePullSecrets), limiti del registro o rete. Da lì si sceglie la correzione.
  - question: L'immagine di un container non contiene shell né strumenti di rete. Come indaghi la sua rete senza ricostruire l'immagine?
    options:
      - Non è possibile
      - Con kubectl debug, aggiungendo un container effimero con gli strumenti, che condivide il namespace di rete del Pod
      - Con kubectl exec
      - Copiando gli strumenti nel container
    answer: 1
    explanation: I container effimeri si aggiungono a un Pod in esecuzione e ne condividono la rete; con --target possono vedere anche i processi del container indicato. Non modificano l'immagine e non riavviano il Pod.
  - question: In un incidente, quale principio vale prima di cancellare un Pod che si comporta male?
    options:
      - Cancellarlo subito, verrà ricreato
      - Raccogliere prima le evidenze (eventi, log precedenti, describe, metriche), perché la sostituzione le cancella
      - Riavviare tutto il namespace
      - Aspettare che si risolva da solo
    answer: 1
    explanation: Cancellare il Pod può ripristinare il servizio, ma elimina log ed eventi che spiegano la causa. Se la mitigazione è urgente, si salvano prima le evidenze in pochi comandi.
sources:
  - title: Kubernetes docs — Troubleshooting Applications
    url: https://kubernetes.io/docs/tasks/debug/debug-application/
  - title: Kubernetes docs — Debug Running Pods
    url: https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/
  - title: Kubernetes docs — Debug Services
    url: https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/
  - title: Kubernetes docs — Debugging DNS Resolution
    url: https://kubernetes.io/docs/tasks/administer-cluster/dns-debugging-resolution/
  - title: Kubernetes docs — Ephemeral Containers
    url: https://kubernetes.io/docs/concepts/workloads/pods/ephemeral-containers/
last_reviewed: 2026-12-17
---

## Concetti

Il troubleshooting efficace segue la catena dei componenti e separa **osservazioni** (ciò che si vede), **ipotesi** (ciò che potrebbe spiegarlo) e **causa confermata** (dimostrata da un'evidenza). Le azioni iniziali sono in sola lettura.

| Sintomo | Dove guardare | Cause frequenti |
|---|---|---|
| `Pending` | eventi `FailedScheduling` | risorse insufficienti, taint, affinity, PVC non legato o in zona sbagliata |
| `ImagePullBackOff` | eventi del Pod | tag inesistente, credenziali del registro, rete, limiti del registro |
| `CrashLoopBackOff` | `logs --previous`, exit code | configurazione mancante, dipendenza assente all'avvio, OOMKilled, liveness aggressiva |
| Running ma non Ready | eventi `Unhealthy`, probe | readiness errata, dipendenza lenta, porta sbagliata |
| 503 / timeout dal Service | EndpointSlice | selector, readiness, targetPort, NetworkPolicy |
| Errori di risoluzione | DNS dal Pod | CoreDNS, NetworkPolicy di egress, `ndots` e nomi non qualificati |

## Come funziona

**Metodo.** Partire dal sintomo visto dai client, scendere per la catena (Ingress, Service, endpoint, Pod, container, nodo), raccogliere evidenze a ogni anello, formulare un'ipotesi e verificarla con un controllo che potrebbe smentirla. Cambiare una cosa alla volta e annotare cosa si è fatto.

**Container effimeri.** `kubectl debug` aggiunge a un Pod in esecuzione un container con gli strumenti necessari, che condivide la rete del Pod; con `--target` vede anche i processi del container indicato. Utile per immagini minimali senza shell.

**Debug di nodo.** `kubectl debug node/NOME` avvia un Pod privilegiato sul nodo con il file system del nodo montato in `/host`: permette di leggere log del kubelet e stato del runtime. Richiede permessi elevati e va usato con la stessa cautela di un accesso amministrativo.

**DNS.** Nei Pod il file `resolv.conf` usa per default `ndots:5`: un nome con meno di 5 punti viene provato prima con i domini di ricerca del cluster. Nomi esterni non qualificati generano più query; un nome che finisce con il punto (`api.example.com.`) evita i tentativi.

## Diagramma

```
sintomo client
  -> Ingress/Gateway (rotta, eventi del controller)
  -> Service (selector, porte)
  -> EndpointSlice (indirizzi pronti?)
  -> Pod (fase, condizioni, eventi)
  -> container (exit code, logs --previous, probe)
  -> nodo (condizioni, pressioni, kubelet, runtime)
ad ogni livello: osservazione -> ipotesi -> verifica
```

## Esempio

Raccolta minima delle evidenze prima di una mitigazione:

```
kubectl get pod NOME -n NS -o wide
kubectl describe pod NOME -n NS > evidenze/describe.txt
kubectl logs NOME -n NS --all-containers --previous > evidenze/logs-previous.txt
kubectl get events -n NS --sort-by=.lastTimestamp > evidenze/events.txt
```

Poi la mitigazione (per esempio rollback o cancellazione del Pod), registrata con l'ora nella timeline dell'incidente. I file di evidenza non devono contenere Secret: non si salvano output di `get secret` né variabili d'ambiente con credenziali.

## Comandi

```
kubectl get pods -n NS -o wide
kubectl describe pod NOME -n NS
kubectl logs NOME -n NS -c CONTAINER --previous
kubectl get events -n NS --field-selector involvedObject.name=NOME
kubectl debug -it NOME -n NS --image=busybox:1.36 --target=CONTAINER
kubectl run dns-test -n NS --rm -it --image=busybox:1.36 --restart=Never -- nslookup kubernetes.default
kubectl debug node/NOME_NODO -it --image=busybox:1.36
```

## Errori comuni

- Cancellare o riavviare prima di raccogliere evidenze.
- Cambiare più parametri insieme e non sapere quale ha risolto.
- Trattare un'ipotesi come causa senza un controllo che la confermi.
- Dimenticare `--previous` e leggere i log del tentativo nuovo invece di quello fallito.
- Lasciare in giro Pod di debug privilegiati sui nodi.

## Caso realistico

Un servizio mostra latenze di 5 secondi su alcune chiamate esterne. I Pod sono sani e gli endpoint pronti. Con un container effimero si vede che ogni risoluzione del nome del provider tenta prima i domini di ricerca del cluster, e una di quelle query va in timeout per un problema di un resolver a monte. Ipotesi verificata: con il nome qualificato con il punto finale la latenza sparisce. La correzione definitiva riguarda il resolver a monte; nel frattempo si usano nomi qualificati e `dnsConfig` con `ndots` ridotto per quel servizio.

## Esercitazione

In un cluster di laboratorio:

1. Provoca tre guasti, uno alla volta: immagine inesistente, variabile di configurazione mancante che fa uscire il processo, selector sbagliato del Service.
2. Per ciascuno, scrivi osservazioni, ipotesi e l'evidenza che conferma la causa.
3. Aggiungi un container effimero a un Pod con immagine minimale e verifica DNS e connettività verso un Service.
4. Rimuovi i Pod di debug al termine.

## Criteri di successo

- Per ogni guasto la causa è confermata da un'evidenza, non dedotta.
- Le evidenze sono state raccolte prima di ogni azione correttiva.
- Nessuna risorsa di debug resta nel cluster.

## Autovalutazione

1. Perché `--previous` è essenziale con un CrashLoopBackOff?
2. Quale vantaggio danno i container effimeri rispetto a `kubectl exec`?
3. Come distingui un problema di DNS da un problema di NetworkPolicy?

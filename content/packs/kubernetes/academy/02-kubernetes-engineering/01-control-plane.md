---
id: k8s-control-plane
kind: lesson
title: "Control plane: kube-apiserver, etcd, scheduler e controller manager"
track: track-02
order: 1
level: base
skill_level: L1
diataxis: explanation
tech: [kubernetes]
tags: [control-plane, kube-apiserver, etcd, scheduler, controller-manager, architecture]
links: [term-k8s-control-plane, term-k8s-kube-apiserver, term-k8s-etcd, term-k8s-scheduler, term-k8s-controller-manager, term-quorum]
objectives:
  - Descrivere il ruolo di kube-apiserver, etcd, kube-scheduler e kube-controller-manager
  - Spiegare il ciclo di riconciliazione fra stato desiderato e stato osservato
  - Riconoscere i sintomi di un control plane degradato e cosa continua a funzionare
compatible_versions:
  - "Kubernetes 1.25+"
quiz:
  - question: Quale componente legge e scrive direttamente su etcd?
    options:
      - Ogni nodo, tramite il kubelet
      - Solo kube-apiserver
      - kube-scheduler e kube-controller-manager
      - Qualsiasi client con un kubeconfig valido
    answer: 1
    explanation: etcd è accessibile solo da kube-apiserver. Scheduler, controller manager, kubelet e client passano tutti dall'API server, che applica autenticazione, autorizzazione e admission.
  - question: Un cluster etcd ha 3 membri e 2 diventano irraggiungibili. Cosa succede?
    options:
      - Il membro rimasto continua ad accettare scritture
      - Il cluster perde il quorum e non accetta più scritture
      - etcd promuove automaticamente un nuovo cluster da 1 membro
      - Le scritture rallentano ma continuano
    answer: 1
    explanation: Il quorum di 3 membri è 2. Con un solo membro raggiungibile non c'è maggioranza, quindi niente scritture e l'API server non può modificare lo stato del cluster. I Pod già in esecuzione continuano però a girare sui nodi.
  - question: Un Pod resta Pending con un evento FailedScheduling. Quale componente ha preso la decisione?
    options:
      - kube-scheduler
      - kubelet
      - kube-controller-manager
      - etcd
    answer: 0
    explanation: Lo scheduler filtra i nodi idonei e assegna il Pod. FailedScheduling significa che nessun nodo ha superato il filtro (risorse, taint, affinity, volumi); il motivo è nel messaggio dell'evento.
sources:
  - title: Kubernetes docs — Cluster Architecture
    url: https://kubernetes.io/docs/concepts/architecture/
  - title: Kubernetes docs — Kubernetes Components
    url: https://kubernetes.io/docs/concepts/overview/components/
  - title: Kubernetes docs — Operating etcd clusters for Kubernetes
    url: https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/
  - title: Kubernetes docs — Kubernetes Scheduler
    url: https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/
  - title: Kubernetes docs — Controllers
    url: https://kubernetes.io/docs/concepts/architecture/controller/
last_reviewed: 2026-12-17
---

## Concetti

Il **control plane** conserva lo stato desiderato del cluster e lavora perché lo stato reale lo raggiunga. È formato da:

- **kube-apiserver**: l'unica porta d'ingresso. Ogni lettura e scrittura (da `kubectl`, dai controller, dai kubelet) passa da qui, con autenticazione, autorizzazione (RBAC) e admission control.
- **etcd**: database chiave-valore distribuito, basato su Raft, dove l'API server salva tutti gli oggetti. È la fonte di verità del cluster.
- **kube-scheduler**: assegna a un nodo i Pod che non ne hanno ancora uno.
- **kube-controller-manager**: esegue i controller integrati (Deployment, ReplicaSet, Node, Job, EndpointSlice e altri), ciascuno con il proprio ciclo di riconciliazione.
- **cloud-controller-manager** (nei cluster su cloud): integra il provider per bilanciatori, route e ciclo di vita dei nodi.

## Come funziona

Kubernetes è dichiarativo: si scrive lo stato desiderato (`spec`), i controller osservano lo stato reale (`status`) e agiscono per ridurre la differenza. Nessun componente "esegue" un comando di deploy: un Deployment creato via API diventa un oggetto in etcd, il controller dei Deployment crea un ReplicaSet, il controller dei ReplicaSet crea i Pod, lo scheduler li assegna ai nodi e il kubelet di quei nodi li avvia.

etcd richiede una **maggioranza** (quorum) dei membri per accettare scritture: con 3 membri ne servono 2, con 5 ne servono 3. Per questo si usa un numero dispari di membri, e un cluster da 2 non tollera più guasti di uno da 1.

Se il control plane non è disponibile, i Pod già in esecuzione continuano a girare: il kubelet non ha bisogno dell'API server per tenerli vivi. Quello che si ferma è il cambiamento: nuovi deploy, scaling, rescheduling dopo un guasto di nodo, aggiornamento degli endpoint.

## Diagramma

```
kubectl / CI / controller esterni
            |
            v
     kube-apiserver  <---->  etcd (3 o 5 membri, quorum Raft)
       ^        ^
       |        |
 scheduler   controller-manager        (control plane)
       |
       v
  kubelet sui nodi worker -> container runtime -> Pod
```

## Esempio

`kubectl apply -f deployment.yaml` con `replicas: 3`:

1. L'API server valida l'oggetto e lo salva in etcd.
2. Il controller dei Deployment crea un ReplicaSet con lo stesso template.
3. Il controller dei ReplicaSet crea 3 Pod senza `nodeName`.
4. Lo scheduler sceglie un nodo per ciascun Pod e scrive l'assegnazione.
5. Il kubelet di ogni nodo vede il Pod assegnato e lo avvia.

## Comandi

Solo lettura:

```
kubectl get --raw='/readyz?verbose'
kubectl get pods -n kube-system -o wide
kubectl get events -A --field-selector reason=FailedScheduling
kubectl get leases -n kube-system
```

Sui cluster gestiti (EKS, AKS, GKE) il control plane non è visibile come Pod: lo stato si legge dal provider e dagli endpoint `/readyz` e `/livez`.

## Errori comuni

- Considerare etcd un dettaglio: senza backup di etcd (nei cluster autogestiti) non si ricostruisce lo stato del cluster.
- Usare 2 o 4 membri etcd: costano di più e non tollerano più guasti di 1 o 3.
- Leggere un Pod Pending come un problema del Pod: spesso è lo scheduler che non trova un nodo idoneo, e il motivo è negli eventi.
- Confondere "il control plane è giù" con "l'applicazione è giù": i Pod esistenti continuano a servire traffico, ma il cluster non reagisce ai guasti.

## Caso realistico

In un cluster autogestito il disco del nodo che ospita etcd si riempie: etcd entra in allarme di spazio e rifiuta le scritture. Le applicazioni continuano a rispondere, ma un rilascio resta bloccato e i Pod di un nodo guasto non vengono ricreati altrove. La diagnosi parte da `/readyz?verbose` (controllo `etcd` fallito) e dai log di etcd; la soluzione è liberare spazio, compattare e deframmentare etcd seguendo la procedura ufficiale, non riavviare i componenti a caso.

## Esercitazione

In un cluster di laboratorio (kind o minikube):

1. Elenca i componenti del control plane in `kube-system` e annota su quale nodo girano.
2. Esegui `kubectl get --raw='/readyz?verbose'` e individua il controllo relativo a etcd.
3. Crea un Deployment con `replicas: 2` e segui la catena con `kubectl get deploy,rs,pods -w`.
4. Crea un Pod che richiede più CPU di quella disponibile su qualsiasi nodo e leggi l'evento FailedScheduling.

## Criteri di successo

- Sai dire per ogni componente cosa smette di funzionare se manca.
- Sai spiegare perché un Pod Pending con FailedScheduling non si risolve riavviando il Pod.
- Sai calcolare il quorum per 3 e 5 membri etcd.

## Autovalutazione

1. Perché il kubelet può tenere in vita i Pod anche con l'API server irraggiungibile?
2. Quale controller crea i Pod di un Deployment?
3. Cosa cambia, per il backup, fra un cluster autogestito e uno gestito dal provider?

---
id: k8s-worker-node
kind: lesson
title: "Worker node: kubelet, container runtime, CNI e CSI"
track: track-02
order: 2
level: base
skill_level: L1
diataxis: explanation
tech: [kubernetes]
tags: [worker-node, kubelet, container-runtime, cri, cni, csi, node]
prerequisites: [k8s-control-plane]
links: [term-k8s-kubelet, term-k8s-container-runtime, term-k8s-cni, term-k8s-csi, term-eviction]
objectives:
  - Descrivere cosa fanno kubelet, container runtime, kube-proxy, plugin CNI e driver CSI su un nodo
  - Spiegare cosa succede ai Pod quando un nodo diventa NotReady
  - Capire quali funzioni dipendono da plugin esterni e non da Kubernetes stesso
compatible_versions:
  - "Kubernetes 1.24+ (dockershim rimosso: runtime CRI come containerd o CRI-O)"
quiz:
  - question: Chi assegna l'indirizzo IP a un Pod?
    options:
      - kube-apiserver
      - Il plugin CNI configurato sul nodo
      - kube-proxy
      - Il container runtime da solo, senza plugin
    answer: 1
    explanation: Il runtime crea il network namespace del Pod e invoca il plugin CNI, che gli assegna l'indirizzo e lo collega alla rete del cluster. kube-proxy gestisce invece l'instradamento verso i Service.
  - question: Un nodo diventa NotReady. Cosa succede ai suoi Pod per impostazione predefinita?
    options:
      - Vengono cancellati immediatamente e ricreati altrove
      - Dopo un periodo di tolleranza (300 secondi di default) vengono rimossi e i controller li ricreano su altri nodi
      - Restano sul nodo finché un operatore non interviene
      - Vengono migrati a caldo su un altro nodo
    answer: 1
    explanation: Il nodo riceve i taint not-ready o unreachable e i Pod hanno una toleration predefinita di 300 secondi. Scaduta, vengono rimossi e i controller (ReplicaSet, StatefulSet) ne creano di nuovi. Kubernetes non migra i Pod a caldo.
  - question: Un cluster usa un plugin CNI che non implementa NetworkPolicy. Cosa succede alle NetworkPolicy create?
    options:
      - L'API server le rifiuta
      - Vengono accettate ma non hanno alcun effetto
      - Bloccano tutto il traffico
      - kube-proxy le applica al posto del CNI
    answer: 1
    explanation: "NetworkPolicy è solo un oggetto API: la applica il plugin di rete. Con un CNI che non la supporta l'oggetto esiste ma il traffico non viene filtrato, ed è un falso senso di sicurezza."
sources:
  - title: Kubernetes docs — Nodes
    url: https://kubernetes.io/docs/concepts/architecture/nodes/
  - title: Kubernetes docs — Container Runtime Interface (CRI)
    url: https://kubernetes.io/docs/concepts/architecture/cri/
  - title: Kubernetes docs — Network Plugins
    url: https://kubernetes.io/docs/concepts/extend-kubernetes/compute-storage-net/network-plugins/
  - title: Kubernetes docs — Volumes (CSI)
    url: https://kubernetes.io/docs/concepts/storage/volumes/#csi
  - title: Kubernetes docs — Taint based evictions
    url: https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions
last_reviewed: 2026-12-17
---

## Concetti

Un **nodo worker** esegue i Pod. Su ogni nodo girano:

- **kubelet**: l'agente del nodo. Registra il nodo, osserva i Pod assegnati, li avvia tramite il runtime, esegue le probe e riporta lo stato all'API server.
- **container runtime**: avvia e ferma i container tramite la **CRI** (Container Runtime Interface). I runtime comuni sono containerd e CRI-O; dalla 1.24 il supporto diretto a Docker Engine (dockershim) non esiste più.
- **kube-proxy** (o un suo sostituto fornito dal CNI): programma le regole che fanno arrivare il traffico di un Service ai Pod.
- **plugin CNI**: assegna gli IP ai Pod e realizza la rete del cluster. Da lui dipende anche l'applicazione delle NetworkPolicy.
- **driver CSI**: collega volumi esterni (dischi cloud, storage di rete) ai Pod.

## Come funziona

Il kubelet confronta continuamente i Pod che l'API server gli assegna con quelli in esecuzione e corregge la differenza. Invia un heartbeat (Lease) all'API server: se smette per un periodo di grazia, il controller dei nodi marca il nodo `NotReady` o `Unknown` e applica i taint `node.kubernetes.io/not-ready` o `node.kubernetes.io/unreachable`.

I Pod ricevono per default una toleration di 300 secondi su quei taint. Scaduta la tolleranza, i Pod del nodo vengono rimossi e i controller li ricreano su altri nodi. Un Pod non si sposta mai: viene sostituito da uno nuovo, con un nuovo IP.

Sotto pressione di risorse (memoria, disco, PID), il kubelet stesso può espellere Pod (eviction) secondo le soglie configurate e la classe QoS.

## Diagramma

```
API server
    ^  assegnazioni, stato, Lease
    |
 kubelet --CRI--> containerd / CRI-O --> container
    |                  |
    |                  +--CNI--> IP del Pod, rete del cluster
    +--CSI--> driver di storage --> volume montato nel Pod
 kube-proxy (o CNI eBPF) --> regole per i Service
```

## Esempio

Un nodo perde la rete. Dopo il periodo di grazia diventa `NotReady`; 300 secondi dopo i Pod di un Deployment vengono rimossi e ricreati altrove. Un Pod di StatefulSet con un volume `ReadWriteOnce` può invece restare bloccato: il nuovo Pod non parte finché il volume non viene staccato dal nodo irraggiungibile.

## Comandi

```
kubectl get nodes -o wide
kubectl describe node NOME_NODO
kubectl get leases -n kube-node-lease
kubectl get pods -A -o wide --field-selector spec.nodeName=NOME_NODO
```

Sul nodo (accesso amministrativo, solo lettura): `crictl ps`, `crictl logs ID`, `journalctl -u kubelet`.

## Errori comuni

- Aspettarsi che un Pod "si sposti" con il suo IP: viene ricreato, con un IP nuovo.
- Creare NetworkPolicy senza verificare che il CNI le applichi.
- Usare `docker ps` per diagnosticare un nodo che usa containerd: non vede i container del kubelet; serve `crictl`.
- Ignorare le condizioni del nodo (`MemoryPressure`, `DiskPressure`, `PIDPressure`) quando i Pod vengono espulsi.

## Caso realistico

Dopo l'aggiornamento di un gruppo di nodi, i nuovi nodi restano `NotReady` con la condizione `NetworkUnavailable`. Il kubelet funziona, ma il DaemonSet del CNI non è stato ancora schedulato perché la sua versione non supporta il nuovo kernel. Nessun Pod applicativo riceve un IP finché il CNI non è aggiornato. La diagnosi parte da `kubectl describe node` e dai Pod del CNI in `kube-system`.

## Esercitazione

In un cluster di laboratorio:

1. Leggi con `kubectl describe node` capacità, allocabile, condizioni e taint di un nodo.
2. Individua il plugin CNI installato (DaemonSet in `kube-system`) e verifica nella sua documentazione se applica le NetworkPolicy.
3. Se il laboratorio ha più nodi, ferma il kubelet di un worker e osserva con `kubectl get nodes -w` e `kubectl get pods -o wide -w` i tempi di NotReady e di sostituzione dei Pod.

## Criteri di successo

- Sai spiegare la differenza fra kubelet, runtime, CNI e CSI.
- Sai prevedere dopo quanto tempo i Pod di un nodo NotReady vengono sostituiti con la configurazione predefinita.
- Sai indicare quale componente controllare quando un Pod non riceve IP.

## Autovalutazione

1. Perché un Pod di StatefulSet con volume ReadWriteOnce può restare bloccato dopo il guasto di un nodo?
2. Che cosa misura il Lease di un nodo?
3. Quale strumento usi sul nodo per vedere i container gestiti da containerd?

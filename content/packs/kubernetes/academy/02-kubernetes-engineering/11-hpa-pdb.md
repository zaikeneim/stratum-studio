---
id: k8s-hpa-pdb
kind: lesson
title: "HorizontalPodAutoscaler e PodDisruptionBudget"
track: track-02
order: 11
level: intermedio
skill_level: L3
diataxis: how-to
tech: [kubernetes]
tags: [hpa, pdb, autoscaling, disruption, capacity]
prerequisites: [k8s-oomkilled-requests-limits-qos, k8s-pod-deployment-rollout]
links: [term-k8s-hpa, term-k8s-pdb, term-throttling, term-eviction]
objectives:
  - Configurare un HPA sulla CPU sapendo da cosa dipende il calcolo
  - Proteggere un servizio dalle interruzioni volontarie con un PDB che non blocchi la manutenzione
  - Riconoscere le interruzioni che un PDB non copre
compatible_versions:
  - "Kubernetes 1.23+ (autoscaling/v2); 1.21+ (policy/v1 per PDB)"
quiz:
  - question: Un HPA con target CPU al 70% non scala mai e mostra unknown come utilizzo. Qual è la causa più probabile?
    options:
      - Il target è troppo alto
      - I container non dichiarano requests di CPU, o la pipeline delle metriche (metrics-server) non è disponibile
      - Il Deployment ha troppe repliche
      - L'HPA funziona solo con la memoria
    answer: 1
    explanation: L'utilizzo è calcolato rispetto alle requests. Senza requests o senza metriche delle risorse l'HPA non ha un valore su cui decidere.
  - question: Un PDB ha maxUnavailable 0 su un Deployment. Cosa succede quando un amministratore esegue kubectl drain su un nodo che ospita uno di quei Pod?
    options:
      - Il drain espelle comunque il Pod
      - Il drain resta bloccato perché l'espulsione violerebbe il budget
      - Il PDB viene ignorato durante il drain
      - Il Pod viene migrato a caldo
    answer: 1
    explanation: drain usa l'Eviction API, che rispetta i PDB. Con maxUnavailable 0 nessuna espulsione è ammessa e la manutenzione dei nodi si blocca.
  - question: Da quale evento un PodDisruptionBudget non protegge?
    options:
      - Il drain di un nodo per aggiornamento
      - Il guasto improvviso di un nodo
      - L'espulsione tramite Eviction API
      - Lo scale-down del cluster autoscaler che usa l'Eviction API
    answer: 1
    explanation: "Il PDB limita solo le interruzioni volontarie che passano dall'Eviction API. Un nodo che si spegne o un kernel panic sono interruzioni involontarie: lì contano repliche distribuite su nodi e zone diverse."
sources:
  - title: Kubernetes docs — Horizontal Pod Autoscaling
    url: https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/
  - title: Kubernetes docs — Disruptions
    url: https://kubernetes.io/docs/concepts/workloads/pods/disruptions/
  - title: Kubernetes docs — Specifying a Disruption Budget for your Application
    url: https://kubernetes.io/docs/tasks/run-application/configure-pdb/
  - title: Kubernetes docs — Resource metrics pipeline
    url: https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/
last_reviewed: 2026-12-17
---

## Concetti

- **HorizontalPodAutoscaler (HPA)**: cambia il numero di repliche di un Deployment o StatefulSet in base a metriche (CPU, memoria, metriche personalizzate o esterne).
- **PodDisruptionBudget (PDB)**: limita quanti Pod di un'applicazione possono essere interrotti volontariamente insieme (`minAvailable` o `maxUnavailable`).

## Come funziona

**HPA.** Con le metriche delle risorse (fornite da metrics-server) l'utilizzo è una percentuale delle **requests**: con request 500m e consumo 350m l'utilizzo è il 70%. Il numero desiderato è, in sintesi, `ceil(repliche attuali × utilizzo attuale / utilizzo obiettivo)`, entro `minReplicas` e `maxReplicas`. Lo scale-down è smorzato da una finestra di stabilizzazione (default 300 secondi) per evitare oscillazioni. L'HPA aggiunge Pod: se il cluster non ha capacità, i Pod restano Pending finché un autoscaler dei nodi non aggiunge nodi.

**PDB.** Le interruzioni **volontarie** (drain dei nodi, scale-down del cluster autoscaler, espulsioni via API) passano dall'Eviction API, che rifiuta un'espulsione se violerebbe il budget. Le interruzioni **involontarie** (guasto del nodo, OOM, crash) non sono limitate dal PDB, ma vengono conteggiate nel budget disponibile.

Un PDB troppo stretto (`maxUnavailable: 0`, o `minAvailable` uguale alle repliche) blocca la manutenzione dei nodi.

## Diagramma

```
carico ↑ -> utilizzo CPU / requests > 70% -> HPA: repliche 3 -> 5
            Pod Pending? -> autoscaler dei nodi aggiunge capacità

drain nodo -> Eviction API -> PDB maxUnavailable 1:
   Pod disponibili 5, uno già fermo -> espulsione rifiutata, il drain riprova
```

## Esempio

```
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: orders }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: orders }
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target: { type: Utilization, averageUtilization: 70 }
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata: { name: orders }
spec:
  maxUnavailable: 1
  selector:
    matchLabels: { app: orders }
```

Se l'HPA gestisce le repliche, il manifest del Deployment non dovrebbe fissare `replicas`, altrimenti ogni `apply` riporta il numero al valore scritto.

## Comandi

```
kubectl get hpa -n NS
kubectl describe hpa orders -n NS
kubectl top pods -n NS
kubectl get pdb -n NS
kubectl describe pdb orders -n NS
```

`ALLOWED DISRUPTIONS` a 0 per lungo tempo è un segnale: il PDB bloccherà la prossima manutenzione.

## Errori comuni

- HPA su container senza requests di CPU.
- HPA e `replicas` nel manifest applicato da GitOps: i due si contendono il valore.
- Scalare sulla CPU un servizio limitato da I/O o da una coda: le repliche crescono senza effetto.
- PDB con `maxUnavailable: 0` o con un solo Pod e `minAvailable: 1`.
- Contare sul PDB per la resilienza ai guasti: servono repliche su nodi e zone diverse.

## Caso realistico

L'aggiornamento dei nodi di un cluster si blocca per ore: `kubectl drain` ripete "Cannot evict pod as it would violate the pod's disruption budget". Un servizio ha una sola replica e un PDB `minAvailable: 1`, quindi nessuna espulsione è mai consentita. La correzione è portare il servizio ad almeno 2 repliche su nodi diversi, poi il PDB `maxUnavailable: 1`; forzare il drain avrebbe causato proprio l'interruzione che il PDB doveva evitare.

## Esercitazione

In un cluster di laboratorio con metrics-server:

1. Crea un Deployment con requests di CPU e l'HPA dell'esempio.
2. Genera carico (per esempio un Pod che invia richieste in ciclo) e osserva con `kubectl get hpa -w` lo scaling e la stabilizzazione allo scale-down.
3. Crea un PDB `maxUnavailable: 1` e prova `kubectl drain --dry-run=server` su un nodo per vedere come il budget viene valutato.

## Criteri di successo

- Sai calcolare l'utilizzo che vede l'HPA dato request e consumo.
- Il PDB consente la manutenzione dei nodi e limita le interruzioni a un Pod alla volta.
- Sai distinguere interruzioni volontarie e involontarie.

## Autovalutazione

1. Perché le requests di CPU influenzano sia lo scheduling sia l'autoscaling?
2. Che cosa succede se l'HPA chiede repliche che il cluster non può ospitare?
3. Come proteggi un servizio dalle interruzioni involontarie, visto che il PDB non lo fa?

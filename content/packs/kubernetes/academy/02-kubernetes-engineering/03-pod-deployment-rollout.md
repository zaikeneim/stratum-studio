---
id: k8s-pod-deployment-rollout
kind: lesson
title: "Pod, ReplicaSet e Deployment: rolling update e rollback"
track: track-02
order: 3
level: base
skill_level: L2
diataxis: how-to
tech: [kubernetes]
tags: [pod, replicaset, deployment, rolling-update, rollback]
prerequisites: [k8s-control-plane]
links: [term-k8s-pod, term-k8s-replicaset, term-k8s-deployment, term-k8s-rolling-update, UNI-K8S-003]
objectives:
  - Distinguere Pod, ReplicaSet e Deployment e il ruolo di ciascuno
  - Configurare un rolling update con maxSurge e maxUnavailable
  - Eseguire e verificare un rollback, sapendo cosa ripristina e cosa no
compatible_versions:
  - "Kubernetes 1.25+ (apps/v1)"
quiz:
  - question: Con replicas 4, maxSurge 1 e maxUnavailable 0, quanti Pod possono esistere al massimo durante il rolling update?
    options:
      - "4"
      - "5"
      - "6"
      - "8"
    answer: 1
    explanation: maxSurge 1 consente un Pod oltre le repliche desiderate (4 + 1 = 5) e maxUnavailable 0 impone di non scendere mai sotto 4 Pod disponibili, quindi il rollout procede un Pod alla volta.
  - question: Cosa ripristina kubectl rollout undo su un Deployment?
    options:
      - Il template dei Pod della revisione precedente, cioè immagine, variabili e configurazione dichiarata nel template
      - Anche i dati scritti dall'applicazione nel database
      - Anche le ConfigMap e i Secret referenziati, alla loro versione precedente
      - Il numero di repliche precedente
    answer: 0
    explanation: Il rollback riattiva il ReplicaSet della revisione precedente, cioè il suo template. Non tocca i dati, né le ConfigMap e i Secret referenziati per nome, né lo scaling. Per questo le migrazioni di schema vanno rese compatibili all'indietro.
  - question: Un Pod creato direttamente, senza controller, viene cancellato dal guasto del suo nodo. Cosa succede?
    options:
      - Il kubelet lo ricrea su un altro nodo
      - Nulla lo ricrea, perché nessun controller lo possiede
      - Lo scheduler lo riassegna
      - Viene ricreato al riavvio del nodo
    answer: 1
    explanation: Un Pod nudo non ha un controller che ne garantisca il numero. Per i carichi applicativi si usano Deployment, StatefulSet, DaemonSet o Job.
sources:
  - title: Kubernetes docs — Pods
    url: https://kubernetes.io/docs/concepts/workloads/pods/
  - title: Kubernetes docs — ReplicaSet
    url: https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/
  - title: Kubernetes docs — Deployments
    url: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/
last_reviewed: 2026-12-17
---

## Concetti

- **Pod**: l'unità minima di esecuzione. Uno o più container che condividono rete (stesso IP) e volumi, sempre sullo stesso nodo. È effimero: non si ripara, si sostituisce.
- **ReplicaSet**: mantiene un numero di Pod uguali a un template, selezionati tramite label. Raramente si usa direttamente.
- **Deployment**: gestisce i ReplicaSet per i carichi stateless. A ogni modifica del template dei Pod crea un nuovo ReplicaSet e sposta gradualmente le repliche dal vecchio al nuovo (**rolling update**); i ReplicaSet precedenti restano a zero repliche come cronologia per il **rollback**.

## Come funziona

La strategia predefinita è `RollingUpdate`, governata da due parametri (default 25% ciascuno):

- `maxSurge`: quanti Pod in più delle repliche desiderate possono esistere durante il rollout;
- `maxUnavailable`: quanti Pod possono mancare rispetto alle repliche desiderate.

Il Deployment avanza solo quando i nuovi Pod diventano **Ready**: senza una readiness probe corretta, un Pod che non serve richieste conta come pronto e il rollout procede comunque. Se il rollout non avanza entro `progressDeadlineSeconds` (default 600), la condizione `Progressing` diventa `False` con motivo `ProgressDeadlineExceeded`: Kubernetes lo segnala ma **non** fa rollback da solo.

`revisionHistoryLimit` (default 10) stabilisce quanti ReplicaSet vecchi conservare. `kubectl rollout undo` riporta il template della revisione precedente; non ripristina dati, ConfigMap, Secret né il numero di repliche.

La strategia `Recreate` ferma tutti i vecchi Pod prima di avviare i nuovi: interruzione certa, ma nessuna convivenza fra due versioni.

## Diagramma

```
Deployment (template v2)
 ├── ReplicaSet v1  replicas 3 -> 2 -> 1 -> 0   (resta come cronologia)
 └── ReplicaSet v2  replicas 0 -> 1 -> 2 -> 3
        ogni passo attende che i nuovi Pod siano Ready
```

## Esempio

```
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders
spec:
  replicas: 4
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels: { app: orders }
  template:
    metadata:
      labels: { app: orders }
    spec:
      containers:
        - name: orders
          image: registry.example.com/orders:1.8.2
          readinessProbe:
            httpGet: { path: /ready, port: 8080 }
```

Con `maxUnavailable: 0` la capacità non scende mai sotto 4 Pod pronti; il costo è un Pod in più durante il rollout.

## Comandi

Lettura:

```
kubectl rollout status deployment/orders -n NS
kubectl rollout history deployment/orders -n NS
kubectl get rs -n NS -l app=orders
kubectl describe deployment orders -n NS
```

Modifica (da eseguire solo dopo approvazione; Stratum li mostra senza eseguirli):

```
kubectl rollout undo deployment/orders -n NS
kubectl rollout undo deployment/orders -n NS --to-revision=N
```

La procedura completa, con verifiche prima e dopo, è UNI-K8S-003.

## Errori comuni

- Usare il tag `latest`: la revisione non cambia quando cambia l'immagine e il rollback non ha nulla a cui tornare.
- Nessuna readiness probe: il rollout "riesce" anche se la nuova versione non risponde.
- Modificare a mano un ReplicaSet gestito da un Deployment: il Deployment lo riporta al suo template.
- Contare sul rollback per annullare una migrazione di database non compatibile all'indietro.
- Cambiare il `selector` di un Deployment esistente: in apps/v1 è immutabile.

## Caso realistico

Un rilascio porta una nuova versione che fallisce la readiness per una variabile mancante. Con `maxUnavailable: 0` il rollout si ferma al primo Pod nuovo: i 4 vecchi Pod continuano a servire traffico, l'impatto per gli utenti è nullo e dopo 10 minuti compare `ProgressDeadlineExceeded`. La correzione è un `rollout undo` (o il rilascio della configurazione mancante), poi la verifica con `rollout status` e con gli endpoint del Service.

## Esercitazione

1. Crea il Deployment dell'esempio con un'immagine pubblica (per esempio `nginx` con un tag preciso).
2. Aggiorna l'immagine a un tag inesistente e osserva `kubectl rollout status` e gli eventi `ErrImagePull`.
3. Verifica che i Pod della versione precedente continuino a servire.
4. Esegui il rollback e controlla con `rollout history` quale revisione è attiva.

## Criteri di successo

- Il rollout difettoso non riduce mai i Pod pronti sotto le repliche desiderate.
- Sai spiegare dalla cronologia quale ReplicaSet corrisponde a quale versione.
- Sai elencare cosa il rollback non ripristina.

## Autovalutazione

1. Perché un Deployment senza readiness probe può completare un rollout difettoso?
2. Che cosa indica la condizione ProgressDeadlineExceeded e chi deve reagire?
3. Quando sceglieresti la strategia Recreate invece di RollingUpdate?

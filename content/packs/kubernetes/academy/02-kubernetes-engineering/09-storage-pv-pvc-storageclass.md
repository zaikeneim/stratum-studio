---
id: k8s-storage-pv-pvc-storageclass
kind: lesson
title: "PersistentVolume, PersistentVolumeClaim e StorageClass"
track: track-02
order: 9
level: intermedio
skill_level: L2
diataxis: explanation
tech: [kubernetes]
tags: [persistentvolume, persistentvolumeclaim, storageclass, storage, csi]
prerequisites: [k8s-worker-node]
links: [term-k8s-pv, term-k8s-pvc, term-k8s-storageclass, term-k8s-csi]
objectives:
  - Spiegare il ciclo di vita di PV e PVC con provisioning dinamico
  - Scegliere access mode, reclaim policy e volumeBindingMode adatti
  - Evitare la perdita di dati alla cancellazione di un PVC
compatible_versions:
  - "Kubernetes 1.29+ (access mode ReadWriteOncePod stabile)"
quiz:
  - question: Una StorageClass ha reclaimPolicy Delete. Cosa succede ai dati quando cancelli il PVC?
    options:
      - Restano sul disco finché un amministratore non li rimuove
      - Il PV e il volume sottostante vengono eliminati, quindi i dati sono persi
      - Il PV torna disponibile per un altro PVC con i dati intatti
      - Kubernetes crea uno snapshot prima di cancellare
    answer: 1
    explanation: Con Delete la cancellazione del PVC elimina il PV e, tramite il driver, il volume. Per dati che devono sopravvivere si usa Retain, si proteggono i PVC e si fanno backup indipendenti dal cluster.
  - question: A cosa serve volumeBindingMode WaitForFirstConsumer?
    options:
      - A ritardare l'avvio del Pod finché il backup è completo
      - A creare il volume solo quando un Pod che lo usa è stato schedulato, nella zona di quel nodo
      - A impedire a più Pod di usare lo stesso volume
      - A cifrare il volume al primo utilizzo
    answer: 1
    explanation: Con Immediate il volume può nascere in una zona diversa da quella dove il Pod potrà girare, e il Pod resta Pending. WaitForFirstConsumer crea il volume dopo la scelta del nodo, rispettando i vincoli di topologia.
  - question: Quale access mode consente il montaggio in lettura e scrittura da Pod su nodi diversi?
    options:
      - ReadWriteOnce
      - ReadWriteOncePod
      - ReadWriteMany
      - ReadOnlyMany
    answer: 2
    explanation: ReadWriteMany richiede uno storage che lo supporti (tipicamente file system di rete). ReadWriteOnce limita il montaggio a un nodo, ReadWriteOncePod a un solo Pod.
sources:
  - title: Kubernetes docs — Persistent Volumes
    url: https://kubernetes.io/docs/concepts/storage/persistent-volumes/
  - title: Kubernetes docs — Storage Classes
    url: https://kubernetes.io/docs/concepts/storage/storage-classes/
  - title: Kubernetes docs — Volume Snapshots
    url: https://kubernetes.io/docs/concepts/storage/volume-snapshots/
last_reviewed: 2026-12-17
---

## Concetti

- **PersistentVolume (PV)**: un volume di storage nel cluster, con capacità, access mode e reclaim policy.
- **PersistentVolumeClaim (PVC)**: la richiesta di storage di un'applicazione (dimensione, access mode, classe). Il Pod usa il PVC, non il PV.
- **StorageClass**: descrive come creare i volumi (driver CSI, parametri come tipo di disco, cifratura, `reclaimPolicy`, `volumeBindingMode`, `allowVolumeExpansion`).

Access mode: `ReadWriteOnce` (un nodo), `ReadOnlyMany`, `ReadWriteMany` (più nodi, se lo storage lo supporta), `ReadWriteOncePod` (un solo Pod).

## Come funziona

Con il **provisioning dinamico** un PVC che indica una StorageClass fa creare al driver CSI un volume e il PV corrispondente, poi li lega (`Bound`). Con `WaitForFirstConsumer` la creazione attende che il Pod sia schedulato, così il volume nasce nella zona del nodo scelto. I volumi a blocchi dei cloud sono legati a una zona: un Pod con un volume in zona A non può partire in zona B.

La **reclaim policy** decide cosa succede al volume quando il PVC viene cancellato: `Delete` (default per i volumi dinamici) lo elimina, `Retain` conserva PV e dati per un recupero manuale.

Il ridimensionamento è possibile se la classe ha `allowVolumeExpansion: true`: si aumenta la richiesta del PVC; ridurla non è supportato.

Gli **snapshot** (`VolumeSnapshot`, se il driver li supporta) catturano il volume in un istante, ma non sono un backup completo: restano spesso nello stesso account o regione e catturano uno stato del disco che, senza coordinamento con l'applicazione, può non essere consistente.

## Diagramma

```
Pod --usa--> PVC data (10Gi, RWO, classe fast-ssd)
                 |  provisioning dinamico (driver CSI)
                 v
              PV pvc-1234 (Bound) --> disco cloud in zona del nodo
StorageClass fast-ssd: reclaimPolicy Retain, WaitForFirstConsumer, expansion on
```

## Esempio

```
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: { name: fast-ssd-retain }
provisioner: ebs.csi.aws.com
reclaimPolicy: Retain
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
parameters:
  type: gp3
  encrypted: "true"
```

Il provisioner e i parametri dipendono dal driver CSI del proprio ambiente; l'esempio usa il driver EBS di AWS.

## Comandi

```
kubectl get storageclass
kubectl get pvc -n NS
kubectl get pv
kubectl describe pvc NOME -n NS
kubectl get volumesnapshot -n NS
```

## Errori comuni

- Dati importanti su una classe con `reclaimPolicy: Delete` senza backup esterni.
- Classe con binding `Immediate` in cluster multi-zona: volumi creati nella zona sbagliata e Pod Pending.
- Aspettarsi `ReadWriteMany` da dischi a blocchi.
- Considerare gli snapshot nello stesso account del cluster un piano di disaster recovery.
- Cancellare un namespace di prova senza controllare i PVC che contiene.

## Caso realistico

Durante la pulizia di un ambiente, un operatore cancella il namespace di un database credendolo di test. La StorageClass ha `reclaimPolicy: Delete`: PVC, PV e dischi vengono eliminati in pochi secondi. Il ripristino è possibile solo dal backup logico notturno, con una perdita di dati pari all'RPO effettivo di quel backup. Dopo l'incidente: classe `Retain` per i dati di produzione, protezione dei namespace critici, backup verificati fuori dal cluster.

## Esercitazione

1. Elenca le StorageClass del cluster e annota per ciascuna provisioner, reclaim policy e binding mode.
2. Crea un PVC e un Pod che lo usa; verifica il PV creato e la sua reclaim policy.
3. Cancella Pod e PVC con una classe `Retain` e osserva lo stato `Released` del PV.
4. Se il driver lo consente, aumenta la dimensione del PVC e verifica il risultato.

## Criteri di successo

- Sai prevedere cosa succede ai dati cancellando un PVC per ogni classe del cluster.
- Sai spiegare un Pod Pending per vincoli di zona del volume.
- Distingui snapshot, backup e replica.

## Autovalutazione

1. Perché `WaitForFirstConsumer` evita i Pod Pending nei cluster multi-zona?
2. Cosa resta da fare dopo che un PV `Retain` è passato a `Released`?
3. Perché uno snapshot nello stesso account del cluster non basta come disaster recovery?

---
id: k8s-backup-dr
kind: lesson
title: "Backup e disaster recovery di un cluster Kubernetes"
track: track-02
order: 16
level: avanzato
skill_level: L3
diataxis: disaster-recovery
tech: [kubernetes]
tags: [backup, disaster-recovery, etcd, velero, restore, rpo, rto]
prerequisites: [k8s-storage-pv-pvc-storageclass, k8s-control-plane]
links: [term-rpo-rto, term-k8s-etcd, term-k8s-pv, term-failover]
objectives:
  - Distinguere cosa va salvato in un cluster (stato degli oggetti, dati dei volumi, configurazione esterna)
  - Scegliere fra snapshot di etcd, backup delle risorse e ricostruzione da GitOps
  - Pianificare e verificare un restore con RPO e RTO misurati
compatible_versions:
  - "Kubernetes 1.25+; cluster autogestiti per gli snapshot di etcd"
quiz:
  - question: In un cluster gestito (per esempio EKS) non hai accesso a etcd. Come proteggi lo stato degli oggetti?
    options:
      - Non serve, il provider fa il backup dei tuoi dati applicativi
      - Con un repository GitOps come fonte dei manifest e con backup delle risorse via API (per esempio Velero), più backup dei dati dei volumi
      - Con kubectl get all -o yaml una volta al mese
      - Con gli snapshot dei nodi
    answer: 1
    explanation: Il provider protegge il proprio control plane, non le tue risorse e i tuoi dati. Il repository GitOps ricostruisce i manifest, uno strumento di backup via API cattura anche ciò che non è nel repository, e i dati dei volumi richiedono backup propri.
  - question: Quando un backup si può considerare valido?
    options:
      - Quando il job di backup termina con successo
      - Quando un restore in un ambiente separato è riuscito e l'applicazione ha superato i controlli funzionali, con tempi misurati
      - Quando il file di backup ha la dimensione attesa
      - Quando è conservato in due copie
    answer: 1
    explanation: Solo il restore dimostra il backup. Il test misura anche l'RTO reale e verifica l'RPO, che spesso differiscono da quelli dichiarati.
  - question: Lo snapshot di un volume di database preso senza coordinamento con il database è sempre utilizzabile?
    options:
      - Sì, lo snapshot è atomico quindi sempre consistente
      - Non necessariamente; può essere solo crash-consistent e per alcuni sistemi servono backup nativi o il coordinamento con l'applicazione
      - Sì, se il volume è cifrato
      - No, gli snapshot non contengono dati
    answer: 1
    explanation: Uno snapshot cattura il disco come dopo uno spegnimento improvviso. Molti database lo recuperano con il proprio log, ma la garanzia viene da backup nativi (per esempio WAL e PITR per PostgreSQL) o da snapshot coordinati, verificati con un restore.
sources:
  - title: Kubernetes docs — Operating etcd clusters, backing up an etcd cluster
    url: https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/#backing-up-an-etcd-cluster
  - title: Velero — documentazione ufficiale
    url: https://velero.io/docs/
  - title: Kubernetes docs — Volume Snapshots
    url: https://kubernetes.io/docs/concepts/storage/volume-snapshots/
last_reviewed: 2026-12-17
---

## Concetti

Un cluster ha tre categorie di stato da proteggere:

1. **Stato degli oggetti** (Deployment, Service, Secret, CRD...): in etcd. Ricostruibile da GitOps per ciò che è nel repository, salvabile con snapshot di etcd (cluster autogestiti) o con backup via API (per esempio Velero).
2. **Dati dei volumi**: nei dischi dietro i PV. Richiedono snapshot o, meglio, backup nativi delle applicazioni (dump, WAL, oplog).
3. **Dipendenze esterne**: DNS, certificati, segreti nei gestori esterni, registri delle immagini, account cloud.

**RPO** (quanti dati si possono perdere) e **RTO** (in quanto tempo si ripristina) si definiscono per servizio e si misurano con i test di restore.

## Come funziona

Lo **snapshot di etcd** (`etcdctl snapshot save`) cattura l'intero stato degli oggetti di un cluster autogestito; il restore ricrea un cluster etcd da quello snapshot e si fa con il control plane fermo, seguendo la procedura ufficiale. Contiene i Secret: va cifrato e conservato con accesso ristretto.

Il **backup via API** (Velero) salva le risorse selezionate (per namespace, label) in un object storage e può coordinare snapshot dei volumi o copie dei dati. Il restore può avvenire in un altro cluster, utile per migrazioni e disaster recovery regionale.

La **ricostruzione da GitOps** ricrea cluster e applicazioni dal repository, ma non i dati: è la base per un RTO basso, da completare con il restore dei dati.

Un piano di disaster recovery dice: quale scenario (perdita di un namespace, di un cluster, di una regione), cosa si ripristina, in che ordine (dipendenze), chi decide e come si verifica il risultato.

## Diagramma

```
scenario: perdita del cluster
 1. nuovo cluster (IaC)            -> minuti/ore
 2. componenti di piattaforma      -> repository GitOps
 3. applicazioni                   -> repository GitOps
 4. dati                           -> backup nativi / snapshot (RPO)
 5. verifica funzionale + DNS      -> RTO misurato a fine passo 5
```

## Esempio

Backup notturno di un namespace con Velero, conservato 30 giorni:

```
velero schedule create shop-nightly \
  --schedule "0 1 * * *" \
  --include-namespaces shop \
  --ttl 720h
```

Il database del namespace ha in più i propri backup nativi con PITR: il backup di Velero ricostruisce risorse e volumi, il backup nativo garantisce la consistenza dei dati.

## Comandi

Lettura e verifica:

```
velero backup get
velero backup describe NOME --details
velero schedule get
ETCDCTL_API=3 etcdctl snapshot status SNAPSHOT.db -w table
```

Creazione di snapshot e restore sono operazioni che modificano sistemi: si eseguono solo secondo il runbook approvato, mai automaticamente.

## Errori comuni

- Snapshot di etcd salvati sullo stesso nodo del control plane, o senza cifratura.
- Backup delle risorse senza i dati dei volumi, o il contrario.
- Considerare la replica (repliche del database, multi-zona) un backup: un errore umano si replica.
- Nessun test di restore, quindi RTO e RPO sconosciuti.
- Backup nello stesso account e nella stessa regione del cluster che devono proteggere.

## Caso realistico

Uno script di pulizia cancella per errore il namespace di produzione di un'applicazione. Le risorse vengono ricreate in 10 minuti dal repository GitOps, ma i volumi con `reclaimPolicy: Delete` sono persi. I dati tornano dal backup nativo del database con PITR fino a 5 minuti prima dell'errore. L'RTO effettivo (55 minuti) supera l'obiettivo dichiarato (30): il post-mortem porta a classi `Retain` per i dati e a un test di restore trimestrale con tempi registrati.

## Esercitazione

In un cluster di laboratorio:

1. Elenca cosa dovresti ripristinare per riportare in servizio un'applicazione del cluster: risorse, dati, dipendenze esterne.
2. Se disponi di Velero, fai il backup di un namespace di prova, cancellalo e ripristinalo; misura il tempo.
3. Per un cluster autogestito di laboratorio, segui la procedura ufficiale per uno snapshot di etcd e verificane lo stato con `snapshot status`.
4. Registra il risultato come report di laboratorio nel workspace.

## Criteri di successo

- Il restore di prova riporta l'applicazione funzionante e il tempo misurato è registrato.
- Sai dire per ogni categoria di stato quale meccanismo la protegge.
- Nessun backup contenente Secret è stato salvato in un luogo non protetto.

## Autovalutazione

1. Perché la replica non sostituisce il backup?
2. Cosa ricostruisce GitOps e cosa no?
3. Come misuri l'RTO reale di un servizio?

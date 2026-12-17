---
id: k8s-statefulset-daemonset-jobs
kind: lesson
title: "StatefulSet, DaemonSet, Job e CronJob: scegliere il controller giusto"
track: track-02
order: 4
level: intermedio
skill_level: L2
diataxis: explanation
tech: [kubernetes]
tags: [statefulset, daemonset, job, cronjob, workload]
prerequisites: [k8s-pod-deployment-rollout]
links: [term-k8s-statefulset, term-k8s-daemonset, term-k8s-job, term-k8s-cronjob, term-k8s-pvc]
objectives:
  - Scegliere fra Deployment, StatefulSet, DaemonSet, Job e CronJob in base al carico
  - Spiegare identità stabile e volumi per replica di uno StatefulSet
  - Configurare Job e CronJob perché un fallimento sia visibile e non si sovrapponga
compatible_versions:
  - "Kubernetes 1.27+ (CronJob timeZone stabile)"
quiz:
  - question: Cosa garantisce uno StatefulSet che un Deployment non garantisce?
    options:
      - Più repliche disponibili durante un guasto
      - Nome e identità di rete stabili per ogni replica e un volume dedicato che la segue
      - Che i dati siano replicati fra i Pod
      - Che i Pod non vengano mai ricreati
    answer: 1
    explanation: Ogni replica ha un nome ordinale (db-0, db-1), un record DNS stabile tramite un Service headless e il proprio PVC da volumeClaimTemplates. La replica dei dati resta compito dell'applicazione (per esempio PostgreSQL o MongoDB).
  - question: Un CronJob di backup dura a volte più del suo intervallo. Quale impostazione evita due esecuzioni sovrapposte?
    options:
      - concurrencyPolicy Forbid
      - backoffLimit 0
      - parallelism 1
      - successfulJobsHistoryLimit 1
    answer: 0
    explanation: Con concurrencyPolicy Forbid una nuova esecuzione viene saltata se la precedente è ancora attiva. parallelism riguarda i Pod dentro un singolo Job, non la sovrapposizione fra Job diversi.
  - question: Quale controller usi per un agente di raccolta log che deve girare su ogni nodo?
    options:
      - Deployment con tante repliche quanti i nodi
      - DaemonSet
      - StatefulSet
      - CronJob
    answer: 1
    explanation: Il DaemonSet esegue un Pod per ogni nodo (o per i nodi selezionati) e lo aggiunge automaticamente quando entra un nodo nuovo.
sources:
  - title: Kubernetes docs — StatefulSets
    url: https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/
  - title: Kubernetes docs — DaemonSet
    url: https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/
  - title: Kubernetes docs — Jobs
    url: https://kubernetes.io/docs/concepts/workloads/controllers/job/
  - title: Kubernetes docs — CronJob
    url: https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/
last_reviewed: 2026-12-17
---

## Concetti

| Controller | Per cosa | Proprietà chiave |
|---|---|---|
| Deployment | servizi stateless | repliche intercambiabili, rolling update |
| **StatefulSet** | database, broker, sistemi con identità | nomi ordinali stabili, un PVC per replica, avvio e arresto ordinati |
| **DaemonSet** | agenti di nodo (log, metriche, CNI, CSI) | un Pod per nodo selezionato |
| **Job** | lavoro che termina (migrazioni, batch) | completamenti, retry con `backoffLimit` |
| **CronJob** | Job pianificati (backup, report) | pianificazione cron, politica di concorrenza |

## Come funziona

**StatefulSet.** Le repliche si chiamano `NOME-0`, `NOME-1`, ... e con un Service headless (`clusterIP: None`) hanno un nome DNS stabile (`NOME-0.SERVICE.NS.svc.cluster.local`). `volumeClaimTemplates` crea un PVC per replica: se il Pod viene ricreato, ritrova lo stesso volume. Con la politica predefinita (`OrderedReady`) i Pod partono in ordine e ciascuno attende che il precedente sia Ready. Ridurre le repliche per default non cancella i PVC: i dati restano, e restano anche i costi.

**DaemonSet.** Il controller crea un Pod su ogni nodo che soddisfa `nodeSelector`, affinity e toleration. Gli agenti che devono girare anche sui nodi del control plane o su nodi con taint richiedono le toleration corrispondenti.

**Job.** Esegue Pod finché un numero di completamenti (`completions`) termina con successo, con `parallelism` Pod alla volta. I fallimenti vengono ritentati fino a `backoffLimit` (default 6), poi il Job è `Failed`. `ttlSecondsAfterFinished` elimina il Job concluso dopo un tempo.

**CronJob.** Crea un Job secondo `schedule` (sintassi cron, fuso orario impostabile con `timeZone`). `concurrencyPolicy` decide cosa fare se l'esecuzione precedente è ancora attiva: `Allow` (default), `Forbid` (salta), `Replace` (sostituisce). `startingDeadlineSeconds` limita il ritardo accettato per un'esecuzione mancata.

## Diagramma

```
StatefulSet "db" + Service headless "db"
  db-0 --PVC data-db-0--> volume A
  db-1 --PVC data-db-1--> volume B      db-1 parte quando db-0 è Ready
  db-2 --PVC data-db-2--> volume C
```

## Esempio

CronJob di backup notturno che non si sovrappone e lascia traccia dei fallimenti:

```
apiVersion: batch/v1
kind: CronJob
metadata:
  name: pg-backup
spec:
  schedule: "15 2 * * *"
  timeZone: "Europe/Rome"
  concurrencyPolicy: Forbid
  startingDeadlineSeconds: 600
  failedJobsHistoryLimit: 5
  jobTemplate:
    spec:
      backoffLimit: 2
      activeDeadlineSeconds: 3600
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: backup
              image: registry.example.com/pg-backup:2.3.0
```

## Comandi

```
kubectl get statefulset,pvc -n NS
kubectl rollout status statefulset/db -n NS
kubectl get daemonset -A
kubectl get cronjob,job -n NS
kubectl get events -n NS --field-selector involvedObject.kind=Job
```

## Errori comuni

- Usare un Deployment con un unico PVC `ReadWriteOnce` per più repliche: solo i Pod sullo stesso nodo possono montarlo, gli altri restano bloccati.
- Pensare che lo StatefulSet replichi i dati: garantisce identità e volumi, la replica la fa il database.
- Cancellare uno StatefulSet aspettandosi che spariscano anche i dati, o il contrario: i PVC seguono la propria politica di ritenzione.
- CronJob di backup con `concurrencyPolicy: Allow` e nessun limite di durata: le esecuzioni si accumulano.
- Considerare riuscito un backup perché il Job è `Complete`: conta solo un restore verificato.

## Caso realistico

Il CronJob di backup di un database impiega sempre più tempo man mano che i dati crescono. Con la politica `Allow` due esecuzioni finiscono per girare insieme, saturano l'I/O del database e la seconda fallisce. Nessuno se ne accorge perché i Job falliti vengono rimossi presto. Correzione: `concurrencyPolicy: Forbid`, `activeDeadlineSeconds`, conservazione dei Job falliti, un alert sull'età dell'ultimo backup riuscito e un test di restore pianificato.

## Esercitazione

1. Crea uno StatefulSet da 2 repliche con un Service headless e `volumeClaimTemplates`; verifica nomi, DNS e PVC.
2. Cancella `NOME-1` e controlla che il Pod ricreato ritrovi lo stesso PVC.
3. Crea un CronJob ogni minuto con un comando che dura 90 secondi e `concurrencyPolicy: Forbid`; osserva che le esecuzioni non si sovrappongono.

## Criteri di successo

- Sai motivare la scelta del controller per un database, un agente di nodo e una migrazione di schema.
- Il Pod ricreato dello StatefulSet monta lo stesso volume di prima.
- Il CronJob non avvia esecuzioni sovrapposte.

## Autovalutazione

1. Perché lo StatefulSet usa un Service headless?
2. Cosa succede ai PVC quando riduci le repliche di uno StatefulSet?
3. Quale differenza c'è fra `parallelism` di un Job e `concurrencyPolicy` di un CronJob?

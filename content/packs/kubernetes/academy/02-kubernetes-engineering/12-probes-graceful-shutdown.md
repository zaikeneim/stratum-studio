---
id: k8s-probes-graceful-shutdown
kind: lesson
title: "Liveness, readiness, startup probe e graceful shutdown"
track: track-02
order: 12
level: intermedio
skill_level: L3
diataxis: production-readiness
tech: [kubernetes]
tags: [liveness-probe, readiness-probe, startup-probe, graceful-shutdown, prestop, sigterm]
prerequisites: [k8s-service-endpointslice-readiness]
links: [term-liveness-probe, term-readiness-probe, term-startup-probe, term-graceful-shutdown, term-crashloopbackoff]
objectives:
  - Assegnare a ogni probe la sua funzione e progettarle senza dipendenze esterne
  - Proteggere gli avvii lenti con la startup probe
  - Ottenere arresti senza errori combinando preStop, gestione di SIGTERM e terminationGracePeriodSeconds
compatible_versions:
  - "Kubernetes 1.25+"
quiz:
  - question: Un'applicazione Java impiega 90 secondi ad avviarsi e viene riavviata in ciclo dalla liveness probe. Qual è la soluzione corretta?
    options:
      - Rimuovere la liveness probe
      - Aggiungere una startup probe che copra il tempo di avvio; liveness e readiness partono solo quando la startup è riuscita
      - Impostare un periodo di liveness di 10 minuti
      - Aumentare le repliche
    answer: 1
    explanation: La startup probe sospende le altre probe finché non riesce, con un tempo massimo di failureThreshold × periodSeconds. Così l'avvio lento è protetto e la liveness resta reattiva dopo.
  - question: Durante un rolling update alcuni client ricevono errori di connessione dai Pod in arresto. Cosa li evita?
    options:
      - Una liveness probe più frequente
      - Un preStop con una breve attesa, così il Pod esce dagli endpoint prima di ricevere SIGTERM, e la gestione di SIGTERM che completa le richieste in corso
      - maxSurge 0
      - Un terminationGracePeriodSeconds di 0
    answer: 1
    explanation: La rimozione dagli endpoint e l'invio di SIGTERM avvengono in parallelo. Un'attesa nel preStop lascia tempo a proxy e kube-proxy di smettere di inviare traffico; poi l'applicazione chiude le connessioni in modo ordinato entro il periodo di grazia.
  - question: Il terminationGracePeriodSeconds è 30 e il preStop dura 25 secondi. Quanto tempo resta all'applicazione dopo SIGTERM prima del SIGKILL?
    options:
      - 30 secondi
      - Circa 5 secondi
      - 55 secondi
      - Nessuno, il preStop sostituisce SIGTERM
    answer: 1
    explanation: Il periodo di grazia comprende il preStop. Dopo 25 secondi di preStop restano circa 5 secondi prima del SIGKILL, quindi i due valori vanno dimensionati insieme.
sources:
  - title: Kubernetes docs — Configure Liveness, Readiness and Startup Probes
    url: https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/
  - title: Kubernetes docs — Pod Lifecycle, Termination of Pods
    url: https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination
  - title: Kubernetes docs — Container Lifecycle Hooks
    url: https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/
last_reviewed: 2026-12-17
---

## Concetti

| Probe | Domanda | Se fallisce |
|---|---|---|
| **startup** | ha finito di avviarsi? | dopo `failureThreshold` tentativi il container viene riavviato; finché non riesce, le altre probe non partono |
| **liveness** | è bloccato senza possibilità di recupero? | il kubelet riavvia il container |
| **readiness** | può servire richieste adesso? | il Pod resta in esecuzione ma esce dal bilanciamento del Service |

**Graceful shutdown**: l'arresto ordinato in cui l'applicazione smette di accettare lavoro nuovo, completa quello in corso e chiude le risorse prima di terminare.

## Come funziona

Quando un Pod viene cancellato (rollout, scale-down, drain):

1. Il Pod passa in `Terminating`; in parallelo il controller degli endpoint lo segna come non pronto e i proxy iniziano a escluderlo, con un ritardo di propagazione.
2. Il kubelet esegue l'hook `preStop`, se presente.
3. Invia `SIGTERM` al processo principale del container.
4. Allo scadere di `terminationGracePeriodSeconds` (default 30, conteggiato dall'inizio, preStop compreso) invia `SIGKILL`.

Poiché i passi 1 e 3 sono in parallelo, senza un'attesa nel preStop il processo può ricevere SIGTERM mentre arriva ancora traffico. Il processo deve gestire SIGTERM: un processo che non lo intercetta (o uno script di shell come PID 1 che non lo inoltra) viene ucciso a fine periodo con le richieste in corso.

Regole di progetto delle probe: liveness semplice e locale (il processo risponde?), readiness che verifica la capacità del Pod di servire senza dipendere da servizi condivisi, startup dimensionata sul tempo di avvio peggiore.

## Diagramma

```
cancellazione del Pod
 ├─ endpoint: ready=false ──> proxy smettono di inviare (qualche secondo)
 └─ kubelet: preStop (attesa 5-10 s) ─> SIGTERM ─> app chiude e termina
                 |<──────── terminationGracePeriodSeconds ────────>| SIGKILL
```

## Esempio

```
containers:
  - name: orders
    image: registry.example.com/orders:1.8.2
    startupProbe:
      httpGet: { path: /health/started, port: 8080 }
      periodSeconds: 5
      failureThreshold: 30        # fino a 150 secondi per avviarsi
    livenessProbe:
      httpGet: { path: /health/live, port: 8080 }
      periodSeconds: 10
      failureThreshold: 3
    readinessProbe:
      httpGet: { path: /health/ready, port: 8080 }
      periodSeconds: 5
    lifecycle:
      preStop:
        exec: { command: ["sh", "-c", "sleep 10"] }
terminationGracePeriodSeconds: 45
```

L'attesa nel preStop richiede che nell'immagine esista `sleep`; con immagini minimali si usa l'alternativa prevista dalla propria versione di Kubernetes o un endpoint HTTP dell'applicazione.

## Comandi

```
kubectl describe pod NOME -n NS
kubectl get events -n NS --field-selector reason=Unhealthy
kubectl logs NOME -n NS --previous
kubectl get pod NOME -n NS -o jsonpath='{.status.containerStatuses[*].lastState}'
```

Il motivo di un riavvio per liveness compare negli eventi (`Liveness probe failed`) e nel `lastState` del container.

## Errori comuni

- Liveness che controlla il database: un problema del database riavvia tutti i Pod.
- Liveness uguale alla readiness: un rallentamento diventa una raffica di riavvii.
- Nessuna startup probe con avvii lenti, compensata da un `initialDelaySeconds` enorme che ritarda il rilevamento dei blocchi.
- Processo che non gestisce SIGTERM, o entrypoint di shell che non lo inoltra.
- preStop più lungo del periodo di grazia.

## Caso realistico

A ogni rilascio di un servizio di pagamento l'1-2% delle richieste fallisce con connessioni chiuse. Il servizio termina subito su SIGTERM e non ha preStop, quindi i Pod si chiudono mentre il bilanciatore li considera ancora validi. Con un preStop di 10 secondi, la gestione di SIGTERM che completa le richieste in corso e un periodo di grazia di 45 secondi, gli errori durante i rilasci scendono a zero, verificato confrontando i tassi di errore di più rilasci.

## Esercitazione

1. Distribuisci un'applicazione con le tre probe dell'esempio (o endpoint equivalenti).
2. Simula un avvio lento e verifica che la startup probe eviti i riavvii.
3. Genera traffico continuo, esegui un rollout e conta gli errori senza preStop e poi con preStop e gestione di SIGTERM.

## Criteri di successo

- Ogni probe ha una funzione distinta e nessuna dipende da servizi condivisi.
- Il rollout con traffico continuo non produce errori.
- Sai calcolare il tempo effettivo che l'applicazione ha dopo SIGTERM.

## Autovalutazione

1. Perché la rimozione dagli endpoint e SIGTERM in parallelo causano errori senza preStop?
2. Quale probe protegge un avvio lento e perché non basta `initialDelaySeconds`?
3. Cosa succede a un processo che ignora SIGTERM?

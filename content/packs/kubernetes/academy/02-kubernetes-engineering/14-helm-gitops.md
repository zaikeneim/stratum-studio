---
id: k8s-helm-gitops
kind: lesson
title: "Helm e GitOps sul cluster: rilasci dichiarativi e riproducibili"
track: track-02
order: 14
level: intermedio
skill_level: L2
diataxis: how-to
tech: [kubernetes, helm]
tags: [helm, gitops, release, drift, reconciliation]
prerequisites: [k8s-pod-deployment-rollout]
links: [term-k8s-helm-release, term-k8s-gitops, term-drift, helm-values-determinism-gitops]
objectives:
  - Usare Helm in modo riproducibile (versioni fissate, values versionati, render prima dell'applicazione)
  - Spiegare i principi GitOps e il ciclo di riconciliazione
  - Gestire una modifica manuale (drift) senza perderla né lasciarla nascosta
compatible_versions:
  - "Helm 3; Kubernetes 1.25+"
quiz:
  - question: Un operatore corregge a mano con kubectl edit un Deployment gestito da un sistema GitOps con riconciliazione automatica. Cosa succede?
    options:
      - La modifica resta finché nessuno cambia il repository
      - Il sistema GitOps riporta il Deployment allo stato del repository e la modifica si perde
      - Il repository viene aggiornato automaticamente con la modifica
      - Il Deployment smette di essere gestito
    answer: 1
    explanation: Nel modello GitOps lo stato desiderato è nel repository e il controller lo riapplica di continuo. Una correzione urgente va riportata nel repository, altrimenti viene annullata alla riconciliazione successiva.
  - question: Perché conviene eseguire helm template o un diff prima di aggiornare una release?
    options:
      - Perché helm upgrade non funziona senza
      - Per vedere esattamente quali manifest cambieranno, versione del chart e values compresi, prima di applicarli
      - Per installare le dipendenze del chart
      - Per cifrare i values
    answer: 1
    explanation: Il render mostra il risultato effettivo di chart e values. Revisionare il diff è il controllo che evita modifiche inattese, come un cambio di Service o di PVC introdotto dal chart.
sources:
  - title: Helm — documentazione ufficiale
    url: https://helm.sh/docs/
  - title: Helm — Chart best practices
    url: https://helm.sh/docs/chart_best_practices/
  - title: OpenGitOps — GitOps principles
    url: https://opengitops.dev/
last_reviewed: 2026-12-17
---

## Concetti

- **Helm**: gestore di pacchetti per Kubernetes. Un **chart** è un insieme di template; i **values** li parametrizzano; una **release** è un'installazione di un chart in un namespace, con una cronologia di revisioni.
- **GitOps**: modello operativo in cui lo stato desiderato è dichiarativo, versionato e immutabile in un repository, viene prelevato automaticamente da un agente nel cluster e riconciliato di continuo (i quattro principi OpenGitOps).
- **Drift**: differenza fra lo stato nel repository e quello nel cluster.

## Come funziona

**Helm** combina chart e values in manifest e li applica, registrando la release. `helm rollback` riporta una release a una revisione precedente dei manifest; come il rollback dei Deployment, non ripristina dati né risorse create fuori dal chart. Per la riproducibilità contano tre cose: versione del chart fissata, values versionati, nessun valore generato a caso nei template (per esempio password create con funzioni casuali, che cambiano a ogni render).

**GitOps** sposta il rilascio dalla pipeline al cluster: la pipeline aggiorna il repository (per esempio il tag dell'immagine nei values), l'agente nel cluster (Argo CD, Flux) rileva la differenza e applica. Il repository è la cronologia dei rilasci; il rollback è un revert.

Il **drift** va reso visibile: con riconciliazione automatica le modifiche manuali vengono annullate; senza, restano e il repository smette di descrivere il cluster.

## Diagramma

```
sviluppatore -> pull request (values: image.tag 1.8.2) -> revisione -> merge
                                   |
             repository GitOps  <--+-- fonte di verità, cronologia, revert
                     |
           agente nel cluster: render chart + values -> diff -> applica
                     ^                                        |
                     +------------ riconciliazione -----------+
```

## Esempio

Values versionati per ambiente, con chart fissato a una versione:

```
# environments/prod/orders/values.yaml
image:
  repository: registry.example.com/orders
  tag: "1.8.2"
replicaCount: 4
resources:
  requests: { cpu: 500m, memory: 512Mi }
  limits: { memory: 768Mi }
```

Il Secret con le credenziali non sta nei values: il chart riferisce un Secret creato da un gestore di segreti, così il repository non contiene valori sensibili.

## Comandi

```
helm list -A
helm history orders -n shop
helm get values orders -n shop
helm template orders ./chart -f environments/prod/orders/values.yaml
helm diff upgrade orders ./chart -f environments/prod/orders/values.yaml
```

`helm diff` richiede il plugin omonimo. Gli aggiornamenti e i rollback (`helm upgrade`, `helm rollback`) sono modifiche: Stratum li genera e li mostra, l'esecuzione resta un'azione esplicita.

## Errori comuni

- Chart non fissato a una versione: lo stesso comando produce risultati diversi nel tempo.
- Funzioni casuali nei template, che cambiano un Secret a ogni render.
- Correzioni urgenti fatte a mano e mai riportate nel repository.
- Values con credenziali in chiaro nel repository.
- Usare insieme `helm upgrade` manuali e un agente GitOps sulla stessa release.

## Caso realistico

Durante un incidente un operatore aumenta a mano le repliche di un servizio. Il giorno dopo il sistema GitOps riconcilia e le riporta al valore del repository proprio durante il picco del mattino. L'incidente si ripete. La correzione strutturale: le modifiche urgenti si fanno con una pull request veloce (o, se fatte a mano, vengono subito riportate nel repository), il drift viene segnalato e l'HPA gestisce le repliche al posto di un numero fisso.

## Esercitazione

1. Scegli un chart pubblico, fissane la versione e salva i values in un file.
2. Esegui `helm template` due volte e verifica che l'output sia identico.
3. Modifica un value, confronta l'output con il precedente e individua quali risorse cambiano.
4. Se hai un agente GitOps in laboratorio, fai una modifica manuale e osserva come viene rilevata e annullata.

## Criteri di successo

- Il render di chart e values è deterministico.
- Sai mostrare il diff di un rilascio prima di applicarlo.
- Sai spiegare dove finisce una correzione manuale in un modello GitOps.

## Autovalutazione

1. Quali sono i quattro principi OpenGitOps?
2. Perché un template con valori casuali rompe la riproducibilità?
3. Come gestisci una correzione urgente in un cluster con riconciliazione automatica?

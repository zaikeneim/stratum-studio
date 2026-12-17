---
id: "UNI-K8S-003"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Rollout e rollback di un Deployment"
domain: "kubernetes/workloads"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Kubernetes 1.27+"]
tech: ["kubernetes"]
tags: ["rollout", "rollback", "deployment"]
permissions: ["get, list, patch su deployments e replicasets nel namespace"]
prerequisites: ["Approvazione della change se in produzione", "Versione precedente nota e funzionante"]
rollback: "kubectl rollout undo deployment/<deployment> -n <ns> --to-revision=<revisione-precedente>"
sources: [{"title": "Kubernetes docs — Deployments: rolling back", "url": "https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-back-a-deployment"}, {"title": "Kubernetes docs — kubectl rollout", "url": "https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/"}]
---

## Scopo

Seguire un rilascio fino al completamento e riportare un Deployment alla revisione precedente quando il rilascio è difettoso.

## Quando usarla

Dopo l'aggiornamento di immagine o configurazione di un Deployment, o quando una nuova versione degrada il servizio.

## Checklist preliminare

- [ ] Revisione attuale e precedente annotate.
- [ ] `maxUnavailable` e `maxSurge` noti.
- [ ] PodDisruptionBudget e capacità del cluster sufficienti per i Pod aggiuntivi.
- [ ] Se il Deployment è gestito da Helm o GitOps, usare quello strumento: un rollback manuale verrebbe sovrascritto.

## Procedura

1. Avanzamento del rilascio.

```
kubectl rollout status deployment/<deployment> -n <ns> --timeout=5m
```

2. Cronologia e dettaglio di una revisione.

```
kubectl rollout history deployment/<deployment> -n <ns>
kubectl rollout history deployment/<deployment> -n <ns> --revision=<n>
```

3. Rollback alla revisione precedente o a una specifica.

```
kubectl rollout undo deployment/<deployment> -n <ns>
kubectl rollout undo deployment/<deployment> -n <ns> --to-revision=<n>
```

4. Attendere il completamento.

```
kubectl rollout status deployment/<deployment> -n <ns> --timeout=5m
```

## Output atteso e interpretazione

- `successfully rolled out`: tutte le repliche aggiornate e disponibili.
- `exceeded its progress deadline`: i nuovi Pod non diventano pronti entro `progressDeadlineSeconds`; il rilascio si ferma ma non torna indietro da solo.

## Errori frequenti

- Fare rollback con kubectl di un'applicazione gestita da Helm o Argo CD.
- Dimenticare che il rollback ripristina il template del Pod, non ConfigMap o Secret esterni modificati.
- `revisionHistoryLimit` a 0: nessuna revisione a cui tornare.

## Verifiche finali e criteri di successo

- [ ] `kubectl rollout status` riporta completato.
- [ ] Immagine attesa in esecuzione (`kubectl get deployment <deployment> -n <ns> -o wide`).
- [ ] Metriche di errore tornate ai valori precedenti.

## Rollback

Il rollback stesso crea una nuova revisione: per tornare alla versione appena annullata usare `rollout undo --to-revision` con il suo numero.

## Escalation

Se il rollback non ripristina il servizio, il problema non è nel template del Pod: coinvolgere il team applicativo e verificare dati, schema del database e dipendenze.

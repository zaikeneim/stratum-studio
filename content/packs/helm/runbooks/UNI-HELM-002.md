---
id: "UNI-HELM-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Rollback e sblocco di una release Helm"
domain: "helm/releases"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Helm 3.x"]
tech: ["helm", "kubernetes"]
tags: ["helm", "rollback", "pending-upgrade"]
permissions: ["Permessi RBAC sulle risorse della chart nel namespace", "get, list su secrets nel namespace"]
prerequisites: ["Revisione funzionante a cui tornare identificata"]
rollback: "helm rollback <release> <revisione-annullata> -n <ns> --wait"
sources: [{"title": "Helm docs — helm rollback", "url": "https://helm.sh/docs/helm/helm_rollback/"}, {"title": "Helm docs — helm history", "url": "https://helm.sh/docs/helm/helm_history/"}]
---

## Scopo

Riportare una release Helm a una revisione funzionante, anche quando è rimasta bloccata in uno stato `pending-*`.

## Quando usarla

Upgrade fallito o difettoso, oppure Helm rifiuta nuove operazioni con `another operation is in progress`.

## Checklist preliminare

- [ ] Nessun upgrade realmente in corso (pipeline CI/CD ferme).
- [ ] Revisione di destinazione verificata in `helm history`.

## Procedura

1. Cronologia e stato.

```
helm history <release> -n <ns>
helm status <release> -n <ns>
```

2. Rollback alla revisione scelta.

```
helm rollback <release> <revisione> -n <ns> --wait --timeout 10m
```

3. Se la release è in `pending-upgrade` o `pending-rollback` senza processi attivi, il rollback alla revisione `deployed` precedente la sblocca. Verificare poi.

```
helm history <release> -n <ns> --max 5
```

## Output atteso e interpretazione

- `Rollback was a success!` e nuova revisione con descrizione `Rollback to <n>`.
- La revisione bloccata resta in cronologia con stato `failed` o `superseded`.

## Errori frequenti

- Annullare una release mentre una pipeline sta ancora eseguendo l'upgrade.
- Cancellare a mano i Secret `sh.helm.release.v1.*`: si perde la cronologia.
- Aspettarsi che il rollback ripristini dati o volumi.

## Verifiche finali e criteri di successo

- [ ] `helm status` riporta `deployed`.
- [ ] Workload pronti e controlli funzionali superati.

## Rollback

Un rollback è a sua volta una revisione: per annullarlo, `helm rollback` alla revisione precedente al rollback.

## Escalation

Se il rollback fallisce per risorse immutabili (es. selector di un Deployment), coinvolgere l'owner della chart: serve una migrazione pianificata.

---
id: "UNI-HELM-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Upgrade controllato di una release Helm"
domain: "helm/releases"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Helm 3.x"]
tech: ["helm", "kubernetes"]
tags: ["helm", "upgrade", "release"]
permissions: ["Permessi RBAC sulle risorse della chart nel namespace", "get, list su secrets nel namespace (storage delle release di Helm)"]
prerequisites: ["Chart e values versionati in Git", "Revisione corrente della release annotata"]
rollback: "helm rollback <release> <revisione-precedente> -n <ns> --wait"
sources: [{"title": "Helm docs — helm upgrade", "url": "https://helm.sh/docs/helm/helm_upgrade/"}, {"title": "Helm docs — helm history", "url": "https://helm.sh/docs/helm/helm_history/"}]
---

## Scopo

Aggiornare una release Helm sapendo in anticipo cosa cambierà e potendo tornare indietro.

## Quando usarla

Nuova versione di chart o modifica dei values di una release esistente.

## Checklist preliminare

- [ ] Contesto kubectl e namespace corretti.
- [ ] `helm status` della release: `deployed`, non `pending-*` o `failed`.
- [ ] Values effettivi correnti salvati.
- [ ] Release non gestita da Argo CD o Flux (altrimenti modificare Git).

## Procedura

1. Stato e values correnti.

```
helm status <release> -n <ns>
helm get values <release> -n <ns> -o yaml > values-<release>-prima.yaml
helm history <release> -n <ns>
```

2. Anteprima: rendering senza applicare.

```
helm upgrade <release> <chart> -n <ns> -f values.yaml --version <versione> --dry-run=server
```

3. Upgrade con attesa e ritorno automatico in caso di fallimento.

```
helm upgrade <release> <chart> -n <ns> -f values.yaml --version <versione> --wait --timeout 10m --atomic
```

## Output atteso e interpretazione

- `STATUS: deployed` e nuova `REVISION`: upgrade completato.
- Con `--atomic`, un fallimento esegue il rollback e riporta l'errore: la release resta sulla revisione precedente.
- `another operation (install/upgrade/rollback) is in progress`: una release bloccata in `pending-*`; vedere UNI-HELM-002.

## Errori frequenti

- Usare `--reuse-values` dopo un cambio di chart: i default nuovi della chart vengono ignorati.
- Dimenticare `--version`: si installa l'ultima versione della chart.
- Considerare il dry-run una validazione completa: non verifica che i Pod partano.

## Verifiche finali e criteri di successo

- [ ] `helm status` riporta `deployed` sulla nuova revisione.
- [ ] Workload della release pronti (`kubectl get pods -n <ns> -l app.kubernetes.io/instance=<release>`).
- [ ] Controlli funzionali dell'applicazione superati.

## Rollback

`helm rollback <release> <revisione> -n <ns> --wait`. Le modifiche a dati, CRD e risorse con `helm.sh/resource-policy: keep` non vengono annullate.

## Escalation

Owner della chart per errori di template; platform team per CRD, webhook di admission o quote del namespace.

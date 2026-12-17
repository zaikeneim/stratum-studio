---
id: pe-09-infrastructure-as-code
kind: lesson
title: "09 · Infrastructure as Code"
track: track-00
order: 9
level: avanzato
skill_level: L2
diataxis: tutorial
tech: [production-engineering]
links: [term-infrastructure-as-code, term-drift, term-idempotenza, UNI-HELM-001]
last_reviewed: 2026-12-17
---

## Obiettivi

- Portare l'infrastruttura sotto controllo di versione.
- Gestire state, lock e moduli Terraform in sicurezza.
- Rilevare e correggere il drift.

## Concetti

Con l'IaC ogni modifica all'infrastruttura passa da una pull request. Elementi chiave:

- **State** remoto, cifrato, versionato e con lock (per esempio S3 con lockfile o DynamoDB): due apply concorrenti corrompono lo state.
- **Piano** sempre letto prima dell'apply; le distruzioni vanno guardate con attenzione.
- **Moduli** con versioni fissate e interfacce semplici.
- **Separazione degli ambienti** con state distinti.
- **Segreti** fuori dal codice e fuori dallo state, dove possibile.

Il drift si rileva con piani periodici. Lo state contiene spesso valori sensibili: non va mai copiato nel workspace né allegato a documenti.

## Scenario

Il cluster EKS è stato creato a mano dalla console due anni fa; ora serve replicarlo per un ambiente di staging.

## Esercitazione

1. Scrivi in Infrastructure Studio un modulo Terraform per una VPC e leggi il grafo delle risorse.
2. Definisci il backend remoto con lock e cifratura.
3. Descrivi la procedura per importare risorse esistenti (`terraform import` o blocchi `import`).
4. Pianifica un controllo periodico del drift.

## Laboratorio

Usa Infrastructure Studio per analizzare il modulo e il Configuration Studio per generare manifest Kubernetes o Helm deterministici dal modello.

## Errori comuni

- State locale sul portatile di una persona.
- Applicare senza leggere il piano.
- Modifiche manuali in console «solo questa volta».

## Decisioni e trade-off

- Importare l'esistente costa, ma ricostruirlo da zero rischia differenze nascoste.
- Moduli generici riusabili contro moduli specifici più semplici da leggere.

## Checklist

- [ ] Codice in Git
- [ ] State remoto con lock
- [ ] Piani revisionati
- [ ] Ambienti separati
- [ ] Controllo del drift pianificato

## Deliverable

Repository IaC con backend configurato e procedura di revisione dei piani.

## Runbook e approfondimenti

`UNI-HELM-001` e `UNI-HELM-002` coprono upgrade e rollback controllati delle release Helm.

## Glossario

- Infrastructure as Code (`term-infrastructure-as-code`)
- Drift (`term-drift`)
- Idempotenza (`term-idempotenza`)

## Autovalutazione

1. Perché lo state va protetto come un segreto?
2. Cosa può andare storto con due apply concorrenti?
3. Come si porta sotto IaC una risorsa creata a mano?

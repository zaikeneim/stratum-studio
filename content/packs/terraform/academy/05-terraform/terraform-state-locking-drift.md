---
id: terraform-state-locking-drift
kind: lesson
title: Stato remoto, locking e gestione del drift in Terraform
track: track-05
order: 1
level: intermedio
skill_level: L2
diataxis: how-to
tech: [terraform, aws]
tags: [iac, state, drift, security]
sources:
  - title: Terraform docs — State
    url: https://developer.hashicorp.com/terraform/language/state
---

## Regola d'oro sullo state

Il file `terraform.tfstate` può contenere credenziali, token e dettagli sensibili in chiaro: **non va mai committato in Git né incluso nei backup del workspace**.

## Controlli essenziali

1. **Backend remoto cifrato con lock** (es. S3 cifrato + lockfile/DynamoDB) e versioning attivo per recuperare da corruzioni.
2. **Versioni fissate**: vincolare sia `required_version` sia le versioni dei provider e dei moduli.
3. **Plan prima di Apply**: salvare il piano (`terraform plan -out=piano.tfplan`), ispezionarlo (anche in JSON con `terraform show -json`) e bloccare modifiche distruttive impreviste su database e reti.

## Autovalutazione

1. Cosa succede se due pipeline eseguono `terraform apply` sullo stesso state senza locking?
2. Perché `terraform.tfvars` e `*.tfstate` sono bloccati in Infrastructure Studio?

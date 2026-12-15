---
id: "UNI-AWS-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Snapshot e restore di un'istanza AWS RDS"
domain: "aws/rds"
category: "dr"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["AWS CLI v2"]
tech: ["aws"]
tags: ["rds", "snapshot", "pitr"]
permissions: ["rds:DescribeDBInstances, rds:CreateDBSnapshot, rds:DescribeDBSnapshots", "rds:RestoreDBInstanceFromDBSnapshot e rds:RestoreDBInstanceToPointInTime per il restore"]
prerequisites: ["Profilo AWS CLI con credenziali temporanee (SSO), mai chiavi statiche nel comando", "Account e regione verificati"]
rollback: "Il restore crea una nuova istanza: eliminarla se non serve (aws rds delete-db-instance, con snapshot finale se contiene dati da conservare)."
sources: [{"title": "AWS docs — Creating a DB snapshot", "url": "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateSnapshot.html"}, {"title": "AWS docs — Restoring a DB instance to a specified time", "url": "https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html"}]
---

## Scopo

Creare uno snapshot manuale di un'istanza RDS e ripristinarlo (o un punto nel tempo) su una nuova istanza.

## Quando usarla

Prima di una modifica rischiosa, test di restore, recupero di dati a un istante precedente.

## Checklist preliminare

- [ ] `aws sts get-caller-identity` mostra l'account atteso.
- [ ] Regione corretta (`--region`).
- [ ] Backup automatici attivi se serve il PITR (`BackupRetentionPeriod` > 0).

## Procedura

1. Identità e istanza.

```
aws sts get-caller-identity --profile <profilo>
aws rds describe-db-instances --db-instance-identifier <istanza> --profile <profilo> --region <regione> --query 'DBInstances[0].[DBInstanceStatus,BackupRetentionPeriod,LatestRestorableTime]'
```

2. Snapshot manuale e attesa.

```
aws rds create-db-snapshot --db-instance-identifier <istanza> --db-snapshot-identifier <istanza>-$(date +%F) --profile <profilo> --region <regione>
aws rds wait db-snapshot-available --db-snapshot-identifier <istanza>-$(date +%F) --profile <profilo> --region <regione>
```

3. Restore su nuova istanza da snapshot.

```
aws rds restore-db-instance-from-db-snapshot --db-instance-identifier <istanza>-restore --db-snapshot-identifier <snapshot> --db-subnet-group-name <subnet-group> --vpc-security-group-ids <sg> --profile <profilo> --region <regione>
```

4. In alternativa, restore a un istante.

```
aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier <istanza> --target-db-instance-identifier <istanza>-pitr --restore-time <YYYY-MM-DDTHH:MM:SSZ> --db-subnet-group-name <subnet-group> --profile <profilo> --region <regione>
```

## Output atteso e interpretazione

- `LatestRestorableTime`: istante più recente ripristinabile con PITR (tipicamente pochi minuti fa).
- Il restore crea sempre una **nuova** istanza: l'originale non cambia. Le applicazioni vanno puntate al nuovo endpoint, o si rinominano le istanze.
- Parameter group e option group vanno specificati se diversi dai default.

## Errori frequenti

- Aspettarsi che il restore sovrascriva l'istanza esistente.
- Dimenticare security group e subnet group: la nuova istanza non è raggiungibile.
- Snapshot manuali dimenticati: restano e costano finché non vengono eliminati.

## Verifiche finali e criteri di successo

- [ ] Nuova istanza `available`.
- [ ] Connessione e query di verifica riuscite.
- [ ] Tempo totale registrato (RTO osservato).

## Rollback

`aws rds delete-db-instance --db-instance-identifier <istanza>-restore --final-db-snapshot-identifier <nome> --profile <profilo> --region <regione>` per l'istanza di prova.

## Escalation

Cloud team per permessi IAM, KMS (snapshot cifrati con chiave di un altro account) o limiti di servizio.

---
id: pe-11-backup-disaster-recovery
kind: lesson
title: "11 · Backup e disaster recovery"
track: track-00
order: 11
level: avanzato
skill_level: L3
diataxis: disaster-recovery
tech: [production-engineering]
links: [UNI-PG-001, UNI-PG-002, UNI-MONGO-002, term-rpo-rto, term-pitr, term-wal, term-oplog, term-failover, term-failback]
last_reviewed: 2026-12-17
---

## Obiettivi

- Distinguere replica, alta disponibilità, backup e disaster recovery.
- Progettare una strategia che rispetti RPO e RTO concordati.
- Dimostrare la recuperabilità con restore test reali.

## Concetti

- **Replica e alta disponibilità** proteggono dai guasti hardware e di nodo, non dagli errori logici: una `DELETE` sbagliata si replica ovunque.
- **Backup** protegge dagli errori logici e dalla corruzione, se è separato, immutabile e ripristinabile.
- **Disaster recovery** è la capacità di riprendere il servizio dopo la perdita di un intero sito o account.

La regola **3-2-1**: tre copie, su due supporti diversi, una fuori sede (oggi spesso anche una immutabile o offline).

Per PostgreSQL: backup logico (`pg_dump`) per oggetti e migrazioni, backup fisico con WAL per PITR. Per MongoDB: `mongodump --oplog` per replica set piccoli, snapshot coordinati o strumenti dedicati per cluster grandi o shardati.

Un backup non ripristinato è un'ipotesi.

## Scenario

Il database ordini ha RPO richiesto di 15 minuti e RTO di un'ora; oggi esiste solo un `pg_dump` notturno sullo stesso server.

## Esercitazione

1. Calcola l'RPO effettivo della configurazione attuale.
2. Progetta in Backup & DR Studio due strategie (logica e fisica con WAL) e confrontale.
3. Esegui il Backup Validation Lab sulla strategia scelta.
4. Pianifica la frequenza dei restore test.

## Laboratorio

Backup & DR Studio: Strategy Designer e Backup Validation Lab (pg_dump, pg_basebackup + WAL con PITR, mongodump --oplog). Il report BVR registra RPO osservato e RTO misurato.

## Errori comuni

- Considerare la replica un backup.
- Backup sullo stesso server o account del database.
- Misurare l'RPO dalla frequenza teorica invece che da un restore.

## Decisioni e trade-off

- PITR riduce l'RPO ma richiede archiviazione continua e restore più lunghi.
- Storage freddo (Glacier) costa poco ma ha tempi di recupero incompatibili con RTO brevi.

## Checklist

- [ ] RPO e RTO concordati
- [ ] Strategia 3-2-1
- [ ] Copia immutabile o fuori account
- [ ] Restore test eseguito
- [ ] Frequenza dei test pianificata

## Deliverable

Strategia di backup in Stratum e report di validazione con RPO e RTO misurati.

## Runbook e approfondimenti

`UNI-PG-001` (backup logico), `UNI-PG-002` (restore isolato e verifica), `UNI-MONGO-002` (backup e restore di un replica set), `UNI-AWS-001` (snapshot RDS).

## Glossario

- RPO e RTO (`term-rpo-rto`)
- PITR (Point-in-Time Recovery) (`term-pitr`)
- WAL (Write-Ahead Log) (`term-wal`)
- Oplog (`term-oplog`)
- Failover (`term-failover`)
- Failback (`term-failback`)

## Autovalutazione

1. Perché la replica non protegge da una cancellazione accidentale?
2. Come si misura l'RPO osservato?
3. Che cosa rende un backup immutabile?

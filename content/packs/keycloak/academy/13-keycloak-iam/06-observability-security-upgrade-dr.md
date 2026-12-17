---
id: kc-06-observability-security-upgrade-dr
kind: lesson
title: Observability, Security, Upgrade, Backup e Disaster Recovery di Keycloak
track: track-keycloak
order: 6
level: avanzato
skill_level: L3
diataxis: production-readiness
prerequisites: [kc-05-production-proxy-tls-db-cluster]
tech: [keycloak]
tags: [observability, security, upgrade, backup, disaster-recovery]
links: [UNI-KC-009, UNI-KC-010, UNI-KC-005, term-rpo-rto, term-pitr]
sources:
  - title: Keycloak — Upgrading Guide
    url: https://www.keycloak.org/docs/latest/upgrading/
  - title: Keycloak — Importing and Exporting Realms
    url: https://www.keycloak.org/server/importExport
  - title: Keycloak — Configuring Metrics
    url: https://www.keycloak.org/observability/configuration-metrics
---

## Obiettivi

Monitorare la salute operativa di Keycloak, pianificare upgrade sicuri con migrazione schema DB e progettare una strategia completa di Backup e Disaster Recovery.

## Observability

Sulla porta management (`9000`):
- `/health/live`, `/health/ready`, `/health/started` alimentano le probe Kubernetes.
- `/metrics` espone metriche JVM, pool connessioni database, cache Infinispan e metriche eventi utente (`KC_EVENT_METRICS_USER_ENABLED=true` dove supportato per login falliti/errori).
- Monitorare: tasso di `401/403` e login failure anomali (segnale di rotazione errata o attacco brute-force), latenza `/token`, saturazione pool PostgreSQL e stabilità membri cluster Infinispan.

## Upgrade controllato

Gli upgrade di major/minor Keycloak eseguono migrazioni Liquibase sullo schema PostgreSQL:
1. Leggere le release note e le breaking changes ufficiali della versione target.
2. Eseguire backup verificato di PostgreSQL **prima** di avviare la nuova versione.
3. Validare prima in staging con una copia sanitizzata e con tutti i custom provider/temi ricompilati contro la versione target.
4. Tenere conto che un downgrade dello schema DB dopo migrazione Liquibase richiede il ripristino del backup PostgreSQL, non un semplice rollback dell'immagine container.

## Backup & Disaster Recovery: il Realm Export NON è un backup completo

Un errore critico diffuso è affidarsi solo a `kc.sh export`:
- **Cosa copre il backup PostgreSQL (pg_basebackup + WAL / PITR)**: l'intero stato persistente (realm, client, utenti, credenziali hashate, ruoli, gruppi, chiavi realm, consensi).
- **Cosa serve oltre al DB per un vero DR**: immagine container con custom provider e temi, manifest/values Kubernetes, segreti esterni (Secret Manager/Vault), certificati TLS, configurazione DNS/proxy e verifica della connettività verso gli Identity Provider federati.
- La procedura operativa completa è in `UNI-KC-009`.

## Autovalutazione

1. Perché un semplice rollback del Deployment Kubernetes spesso non basta dopo un upgrade fallito di Keycloak?
2. Perché `kc.sh export` non può essere considerato un backup completo di Disaster Recovery?
3. Quali 4 segnali di osservabilità permettono di individuare precocemente un guasto di autenticazione in produzione?
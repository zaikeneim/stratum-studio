---
id: "UNI-KC-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Database PostgreSQL di Keycloak non disponibile"
domain: "keycloak/database"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "postgresql", "database", "pool", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile: procedura di diagnosi in sola lettura."
sources: [{"title": "Keycloak — Configuring the Database", "url": "https://www.keycloak.org/server/db"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Keycloak DB unavailable", "start": "ready", "nodes": [{"id": "ready", "question": "/health/ready segnala database DOWN o timeout Agroal?", "command": "kc-health-check", "answers": [{"label": "Sì", "next": "pg"}, {"label": "No", "outcome": "Il problema non è la connessione al DB: seguire UNI-KC-001."}]}, {"id": "pg", "question": "PostgreSQL risponde a pg_isready ed è raggiungibile dal namespace Keycloak?", "command": "pg-health", "answers": [{"label": "No", "outcome": "Database fermo, failover in corso o NetworkPolicy/SG bloccati: seguire UNI-PG-001 e UNI-K8S-001."}, {"label": "Sì", "outcome": "Verificare saturazione connessioni (pg-activity), credenziali ruotate o certificato TLS del database."}]}]}
---

## Scopo

Isolare e diagnosticare la perdita di connettività o la saturazione del pool tra Keycloak e il database PostgreSQL.

## Quando usarla

/health/ready è DOWN, i log Keycloak mostrano errori Agroal/JDBC (Connection refused, 	oo many clients already, password authentication failed) o le operazioni di login/admin vanno in timeout.

## Checklist preliminare

- [ ] Endpoint/host PostgreSQL di Keycloak identificato.
- [ ] Stato cluster PostgreSQL (primary/standby) noto.
- [ ] Nessun riavvio cieco prima di raccogliere log e stato connessioni.

## Procedura

1. Controllare /health/ready (kc-health-check) e i log Keycloak (k8s-logs) per distinguere errore di rete, autenticazione TLS/credenziali o esaurimento pool.
2. Verificare la salute di PostgreSQL (pg-health) e le connessioni/lock attivi (pg-activity, pg-locks).
3. Controllare kc.sh show-config (kc-show-config) per confermare kc.db-url e parametri del pool.
4. Verificare eventuali rotazioni recenti del Secret DB non propagate ai Pod Keycloak.

## Output atteso e interpretazione

PostgreSQL accetta connessioni, il numero di connessioni attive è sotto max_connections e Keycloak riporta /health/ready UP.

## Errori frequenti

- Aumentare KC_DB_POOL_MAX_SIZE su molte repliche fino a superare max_connections di PostgreSQL.
- Trascurare la scadenza del certificato TLS del server PostgreSQL.

## Verifiche finali e criteri di successo

1. /health/ready torna HTTP 200. 2. Latenza query DB nella norma. 3. Nessun errore Agroal nei log per 5 minuti.

## Rollback

Non applicabile: procedura di diagnosi in sola lettura.

## Escalation

Escalare a DBA / Database Reliability Engineer se PostgreSQL è in stato degradato, disco pieno o replica bloccata (UNI-PG-001, UNI-PG-003).
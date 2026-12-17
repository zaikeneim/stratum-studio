---
id: "UNI-KC-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Keycloak non disponibile (unavailable / HTTP 502-503)"
domain: "keycloak/availability"
category: "triage"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "unavailable", "503", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile: procedura di diagnosi in sola lettura."
sources: [{"title": "Keycloak — Configuring Health", "url": "https://www.keycloak.org/observability/health"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Keycloak unavailable", "start": "pods", "nodes": [{"id": "pods", "question": "I Pod Keycloak sono Running e READY?", "command": "k8s-pods-diagnostics", "answers": [{"label": "No", "next": "health"}, {"label": "Sì", "next": "discovery"}]}, {"id": "health", "question": "/health/ready su porta 9000 restituisce 200 UP?", "command": "kc-health-check", "answers": [{"label": "No", "outcome": "Controllare connettività PostgreSQL (UNI-KC-002), memoria JVM e log di avvio Quarkus."}, {"label": "Sì", "outcome": "Verificare selector Service, EndpointSlice e NetworkPolicy del cluster (UNI-K8S-001)."}]}, {"id": "discovery", "question": "Il documento OIDC .well-known risponde dietro il reverse proxy?", "command": "kc-oidc-discovery", "answers": [{"label": "No", "outcome": "Guasto su DNS, TLS, Ingress o reverse proxy davanti a Keycloak."}, {"label": "Sì", "outcome": "Keycloak è raggiungibile: verificare i singoli errori token/client (UNI-KC-003 o UNI-KC-006)."}]}]}
---

## Scopo

Diagnosticare rapidamente l'indisponibilità del servizio Keycloak separando guasti di Pod/JVM, database PostgreSQL e catena Ingress/reverse proxy.

## Quando usarla

Gli utenti non raggiungono la pagina di login, i servizi ricevono timeout/502/503 su /token o /certs oppure gli alert di readiness sono attivi.

## Checklist preliminare

- [ ] Contesto cluster e namespace Keycloak verificati.
- [ ] Orario di inizio e ultimi deploy/modifiche annotati.
- [ ] Stato dei Pod e del database PostgreSQL verificabile in sola lettura.

## Procedura

1. Verificare stato Pod, riavvii ed eventi Kubernetes (k8s-pods-diagnostics).
2. Verificare /health/live e /health/ready sulla porta management 9000 (kc-health-check).
3. Ispezionare i log recenti (k8s-logs o kc-container-logs) cercando eccezioni DB, OOM o errori di avvio.
4. Verificare l'endpoint pubblico OIDC discovery (kc-oidc-discovery) per isolare eventuali problemi di reverse proxy/TLS.

## Output atteso e interpretazione

Pod Running e READY, /health/live e /health/ready con HTTP 200 UP, e /.well-known/openid-configuration raggiungibile via HTTPS.

## Errori frequenti

- Interrogare /health/ready sulla porta 8080 invece della porta management 9000 (Keycloak 25+).
- Riavviare i Pod prima di controllare se il problema è il database PostgreSQL.

## Verifiche finali e criteri di successo

1. Tutti i Pod READY. 2. Discovery OIDC e JWKS rispondono HTTP 200. 3. Login di prova su realm non di produzione o health sintetico superato.

## Rollback

Non applicabile: procedura di diagnosi in sola lettura.

## Escalation

Se il database è irraggiungibile passare subito a UNI-KC-002 e coinvolgere il DBA; se l'Ingress/LB fallisce coinvolgere il team Network/Platform.
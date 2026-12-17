---
id: "UNI-KC-010"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Osservabilità operativa di Keycloak (Health, Metrics, Pool DB, JVM, Cache)"
domain: "keycloak/observability"
category: "checklist"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "observability", "metrics", "prometheus", "health"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile: checklist di verifica in sola lettura."
sources: [{"title": "Keycloak — Configuring Metrics", "url": "https://www.keycloak.org/observability/configuration-metrics"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
---

## Scopo

Verificare la copertura di osservabilità di Keycloak in produzione: health/readiness, metriche Prometheus, errori di autenticazione, latenza, pool PostgreSQL, JVM e cluster Infinispan.

## Quando usarla

Prima del go-live (Production Readiness Review), dopo modifiche allo stack Prometheus/Grafana o durante l'analisi di degradazioni prestazionali.

## Checklist preliminare

- [ ] Immagine compilata con KC_HEALTH_ENABLED=true e KC_METRICS_ENABLED=true.
- [ ] Porta management 9000 raggiungibile da kubelet e Prometheus ma bloccata sull'Ingress pubblico.
- [ ] Dashboard e alert associati ai runbook UNI-KC-001..009.

## Procedura

1. Verificare /health/live e /health/ready sulla porta management (kc-health-check).
2. Verificare lo scrape delle metriche (kc-metrics-scrape) controllando la presenza di:
   - Metriche JVM (heap, GC pause, thread).
   - Metriche pool connessioni PostgreSQL (attive, in attesa, timeout).
   - Metriche HTTP (request rate, latenza p95/p99, errori 4xx/5xx su /token e /auth).
   - Metriche eventi autenticazione/login failure (dove abilitate).
   - Metriche cache/cluster Infinispan (dimensione cluster, hit/miss, eviction).
3. Verificare che la NetworkPolicy consenta solo al namespace monitoring di interrogare la porta 9000.

## Output atteso e interpretazione

Target Prometheus UP, tutte le famiglie di metriche presenti e alert configurati su sintomi (error rate login/token, latenza, readiness, pool DB).

## Errori frequenti

- Esporre /metrics su Internet insieme alla porta applicativa.
- Monitorare solo CPU/RAM ignorando saturazione del pool PostgreSQL e picchi di invalid_token/login failure.

## Verifiche finali e criteri di successo

1. /metrics risponde 200 sulla porta 9000. 2. Prometheus mostra target UP. 3. Alert di readiness e error rate verificati.

## Rollback

Non applicabile: checklist di verifica in sola lettura.

## Escalation

Coinvolgere il team Observability/Platform se il ServiceMonitor non viene scoperto o la cardinalità delle label richiede tuning.
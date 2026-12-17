---
id: kc-05-production-proxy-tls-db-cluster
kind: lesson
title: "Configurazione di produzione: Build vs Runtime, Proxy, TLS, PostgreSQL e Cluster"
track: track-keycloak
order: 5
level: avanzato
skill_level: L3
diataxis: production-readiness
prerequisites: [kc-02-architecture-realm-client-roles]
tech: [keycloak]
tags: [production, proxy, hostname, tls, postgresql, infinispan, kubernetes]
links: [term-kc-issuer, UNI-KC-001, UNI-KC-002, UNI-KC-006]
sources:
  - title: Keycloak — Running Keycloak in a Container
    url: https://www.keycloak.org/server/containers
  - title: Keycloak — Using a Reverse Proxy
    url: https://www.keycloak.org/server/reverseproxy
  - title: Keycloak — Configuring Distributed Caches
    url: https://www.keycloak.org/server/caching
---

## Obiettivi

Progettare un deployment Keycloak production-ready distinguendo build-time e runtime, configurando correttamente Reverse Proxy, Hostname v2, TLS, PostgreSQL e clustering Infinispan.

## Build-time vs Runtime (Quarkus)

Non usare **mai** `kc.sh start-dev` in produzione (usa database H2 in memoria, disabilita cache e rilassa controlli di sicurezza).
1. **Build-time (`kc.sh build`)**: eseguito durante `docker build` per integrare driver `KC_DB=postgres`, `KC_HEALTH_ENABLED=true`, `KC_METRICS_ENABLED=true`, provider JAR e temi custom. Riduce i tempi di startup del Pod ed evita ricompilazioni a ogni avvio.
2. **Runtime (`kc.sh start --optimized`)**: avvia l'immagine precompilata applicando solo le variabili di ambiente (`KC_HOSTNAME`, `KC_PROXY_HEADERS`, `KC_DB_URL`, credenziali da Secret/Vault).

## Reverse Proxy, Hostname v2 e TLS

- Impostare `KC_HOSTNAME=https://auth.example.com` (Hostname v2 in Keycloak 25+).
- Dietro Ingress o Load Balancer con terminazione TLS, configurare `KC_PROXY_HEADERS=xforwarded` (o `forwarded`) e assicurarsi che il proxy sovrascriva gli header `X-Forwarded-*` provenienti da client esterni non fidati.
- Non esporre pubblicamente la console `/admin` se non serve dall'esterno (`KC_HOSTNAME_ADMIN` separato o regola Ingress dedicata) e **mai** esporre la porta management `9000` su Internet.

## Database PostgreSQL e Clustering

- Usare PostgreSQL dedicato con TLS abilitato, connection pool dimensionato rispetto a `max_connections` del DB e backup continuo (WAL/PITR).
- Con più repliche in Kubernetes, configurare il discovery Infinispan (`KC_CACHE_STACK=kubernetes` o `jdbc-ping` in Keycloak 26+) e verificare che la `NetworkPolicy` consenta la porta di cluster TCP (7800) tra i Pod Keycloak.

## Errori comuni

- Avviare Keycloak senza `--optimized` in un container con filesystem read-only (fallisce tentando di ricostruire l'immagine Quarkus).
- Scalare a 3 repliche lasciando cache locale o bloccando la porta 7800 nella NetworkPolicy: gli utenti perdono la sessione a ogni richiesta bilanciata su un altro Pod.

## Autovalutazione

1. Quali opzioni vanno impostate durante `kc.sh build` e quali a runtime con `kc.sh start --optimized`?
2. Perché la porta management `9000` non deve essere esposta sull'Ingress pubblico?
3. Quale sintomo osservi se 2 repliche Keycloak non riescono a formare il cluster Infinispan?
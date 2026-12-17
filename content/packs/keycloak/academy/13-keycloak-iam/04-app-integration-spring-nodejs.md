---
id: kc-04-app-integration-spring-nodejs
kind: lesson
title: Integrazione con Spring Security e Node.js
track: track-keycloak
order: 4
level: intermedio
skill_level: L2
diataxis: how-to
prerequisites: [kc-03-tokens-pkce-exchange]
tech: [keycloak]
tags: [spring-security, nodejs, oidc, jwt, bff]
links: [term-kc-oidc, term-kc-jwt, term-kc-jwks, term-kc-issuer, term-kc-audience, UNI-KC-003, UNI-KC-006]
sources:
  - title: Spring Security — OAuth 2.0 Resource Server JWT
    url: https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html
  - title: Keycloak — Securing Applications and Services
    url: https://www.keycloak.org/docs/latest/securing_apps/
---

## Obiettivi

Integrare applicazioni Spring Boot e Node.js con Keycloak usando librerie OIDC standard (senza adapter Keycloak deprecati), gestendo issuer, audience, cache JWKS e propagazione sicura del contesto.

## Principio fondamentale: librerie OIDC standard

Gli adapter proprietari di Keycloak (es. `keycloak-spring-boot-adapter`, `keycloak-connect`) sono stati deprecati e rimossi nelle versioni moderne. In produzione si usano librerie conformi a OIDC/OAuth 2.0:

- **Spring Boot / Spring Security**: `spring-boot-starter-oauth2-resource-server` (per API) e `spring-boot-starter-oauth2-client` (per BFF/web app). Configurare `spring.security.oauth2.resourceserver.jwt.issuer-uri` sull'URL pubblico del realm e aggiungere un `JwtAudienceValidator` esplicito.
- **Node.js (Express / Fastify / NestJS)**: validazione JWT con librerie standard (`jose` + `createRemoteJWKSet` con timeout e cache) oppure client OIDC certificati (`openid-client`) lato BFF.

## Trappola tipica in Kubernetes: Split-Horizon Issuer

Dentro il cluster Kubernetes un'applicazione può raggiungere Keycloak via Service interno (`http://keycloak.auth.svc:8080`), ma il browser accede via HTTPS pubblico (`https://auth.example.com`).
Se il Resource Server usa l'URL interno come `issuer-uri`, la validazione fallisce perché il campo `iss` nel token emesso per il browser contiene `https://auth.example.com`.
Soluzione: fissare `KC_HOSTNAME` sull'URL pubblico HTTPS e configurare `issuer-uri` / `jwk-set-uri` coerentemente (eventualmente separando `jwk-set-uri` interno dal valore atteso di `iss`, solo se documentato e testato).

## Errori comuni

- Disabilitare la verifica TLS (`NODE_TLS_REJECT_UNAUTHORIZED=0`) in staging/prod invece di montare la CA aziendale nel truststore.
- Chiamare l'endpoint JWKS a ogni singola richiesta HTTP senza caching, saturando Keycloak sotto carico.
- Loggare l'header `Authorization: Bearer ...` nei log applicativi.

## Autovalutazione

1. Perché non si devono usare gli storici adapter specifici di Keycloak in nuovi servizi?
2. Come si manifesta uno *split-horizon issuer mismatch* in Kubernetes?
3. Cosa succede alle prestazioni se un servizio Node.js non mette in cache il JWKS?
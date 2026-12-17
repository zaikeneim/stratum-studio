---
id: term-kc-jwt
kind: term
title: "JWT (JSON Web Token)"
aliases: ["JWT", "JSON Web Token"]
tech: ["keycloak"]
tags: ["jwt", "oidc", "security"]
links: ["term-kc-jws", "term-kc-jwks", "term-kc-access-token", "term-kc-id-token"]
sources:
  - title: "Documentazione ufficiale — JWT (JSON Web Token)"
    url: https://datatracker.ietf.org/doc/html/rfc7519
last_reviewed: 2026-12-17
---

Formato compatto e URL-safe (RFC 7519) per rappresentare claim JSON firmati (JWS) o cifrati (JWE) trasferiti tra Identity Provider e servizi.

## Esempio

Un Access Token JWT contiene header (`alg`, `kid`), payload (`iss`, `sub`, `aud`, `exp`, ruoli) e firma crittografica verificabile senza chiamare Keycloak a ogni richiesta.

## Rilevanza operativa

Un JWT firmato non è cifrato: chiunque lo intercetti può leggerne i claim in Base64URL; non inserire mai segreti o dati sensibili nei claim.
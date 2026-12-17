---
id: term-kc-jwks
kind: term
title: "JWKS (JSON Web Key Set)"
aliases: ["JWKS", "JWK Set"]
tech: ["keycloak"]
tags: ["jwks", "jwt", "cryptography", "keycloak"]
links: ["term-kc-jws", "term-kc-jwt", "UNI-KC-003", "UNI-KC-005"]
sources:
  - title: "Documentazione ufficiale — JWKS (JSON Web Key Set)"
    url: https://datatracker.ietf.org/doc/html/rfc7517
last_reviewed: 2026-12-17
---

Documento JSON (RFC 7517) esposto dall'endpoint `.../protocol/openid-connect/certs` che pubblica le chiavi pubbliche attive e passive del realm.

## Esempio

Dopo una rotazione di chiavi del realm, Keycloak mantiene temporaneamente la vecchia chiave pubblica in JWKS in stato passive così i token già emessi restano validi fino a scadenza.

## Rilevanza operativa

Se una chiave viene eliminata anziché messa in stato passive, tutti i token emessi poco prima diventano immediatamente invalidi (HTTP 401 diffusi).
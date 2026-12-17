---
id: term-kc-issuer
kind: term
title: "Issuer (claim iss)"
aliases: ["iss", "OIDC Issuer"]
tech: ["keycloak"]
tags: ["oidc", "jwt", "hostname", "keycloak"]
links: ["term-kc-realm", "term-kc-oidc", "UNI-KC-006"]
sources:
  - title: "Documentazione ufficiale — Issuer (claim iss)"
    url: https://www.keycloak.org/server/hostname
last_reviewed: 2026-12-17
---

Identificativo URL univoco (`iss`) dell'Authorization Server e del realm che ha emesso il token, es. `https://auth.example.com/realms/prod`.

## Esempio

Tutti i microservizi confrontano il claim `iss` di ogni JWT con l'issuer atteso del realm di produzione.

## Rilevanza operativa

Una configurazione errata di `KC_HOSTNAME` o `KC_PROXY_HEADERS` dietro reverse proxy genera un `iss` in `http://` o con host interno, bloccando l'intera autenticazione applicativa.
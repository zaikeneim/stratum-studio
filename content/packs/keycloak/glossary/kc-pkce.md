---
id: term-kc-pkce
kind: term
title: "PKCE (Proof Key for Code Exchange)"
aliases: ["PKCE", "RFC 7636"]
tech: ["keycloak"]
tags: ["pkce", "oauth2", "security"]
links: ["term-kc-auth-code", "term-kc-client"]
sources:
  - title: "Documentazione ufficiale — PKCE (Proof Key for Code Exchange)"
    url: https://datatracker.ietf.org/doc/html/rfc7636
last_reviewed: 2026-12-17
---

Estensione di sicurezza dell'Authorization Code Flow che lega la richiesta di autorizzazione e lo scambio del codice tramite una coppia `code_verifier` / `code_challenge` (S256).

## Esempio

Una SPA genera un `code_verifier` casuale, invia il suo hash SHA-256 (`S256`) a Keycloak e presenta il verifier originale allo scambio del codice.

## Rilevanza operativa

Obbligatorio per client pubblici e raccomandato anche per client confidenziali; configurabile come obbligatorio (`S256`) direttamente nelle impostazioni avanzate del client Keycloak.
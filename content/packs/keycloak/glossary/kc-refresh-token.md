---
id: term-kc-refresh-token
kind: term
title: "Refresh Token"
aliases: ["Refresh Token"]
tech: ["keycloak"]
tags: ["oauth2", "token", "session"]
links: ["term-kc-access-token", "term-kc-auth-code"]
sources:
  - title: "Documentazione ufficiale — Refresh Token"
    url: https://datatracker.ietf.org/doc/html/rfc6749#section-1.5
last_reviewed: 2026-12-17
---

Credenziale a durata più lunga usata dal client per ottenere nuovi Access Token senza richiedere nuovamente le credenziali all'utente.

## Esempio

Ogni 5 minuti il BFF presenta il Refresh Token a Keycloak per rinnovare l'Access Token scaduto mentre la sessione SSO resta attiva.

## Rilevanza operativa

Un Refresh Token compromesso permette di rigenerare Access Token: conservarlo lato server (BFF) o abilitare rotazione con revoca su riuso.
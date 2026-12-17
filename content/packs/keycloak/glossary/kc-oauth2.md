---
id: term-kc-oauth2
kind: term
title: "OAuth 2.0"
aliases: ["OAuth2", "RFC 6749"]
tech: ["keycloak"]
tags: ["oauth2", "authorization", "security"]
links: ["term-kc-oidc", "term-kc-auth-code", "term-kc-client-credentials"]
sources:
  - title: "Documentazione ufficiale — OAuth 2.0"
    url: https://datatracker.ietf.org/doc/html/rfc6749
last_reviewed: 2026-12-17
---

Framework standard di autorizzazione delegata che permette a un client di ottenere accesso limitato a risorse HTTP tramite Access Token senza condividere la password dell'utente.

## Esempio

Un portale B2B ottiene un Access Token con scope `invoices:read` per interrogare l'API di fatturazione per conto dell'utente.

## Rilevanza operativa

I flussi obsoleti (Implicit e Resource Owner Password Credentials) non vanno usati in nuovi progetti: adottare Authorization Code + PKCE o Client Credentials.
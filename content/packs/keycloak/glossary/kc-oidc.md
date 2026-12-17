---
id: term-kc-oidc
kind: term
title: "OIDC (OpenID Connect)"
aliases: ["OpenID Connect", "OIDC"]
tech: ["keycloak"]
tags: ["oidc", "authentication", "keycloak"]
links: ["term-kc-oauth2", "term-kc-id-token", "term-kc-issuer"]
sources:
  - title: "Documentazione ufficiale — OIDC (OpenID Connect)"
    url: https://openid.net/specs/openid-connect-core-1_0.html
last_reviewed: 2026-12-17
---

Layer di autenticazione costruito sopra OAuth 2.0 che standardizza identità utente (ID Token), discovery automatico e gestione sessione/logout.

## Esempio

Un'applicazione configura il solo `issuer-uri` del realm e scopre automaticamente endpoint di autorizzazione, token, JWKS e logout tramite `.well-known/openid-configuration`.

## Rilevanza operativa

Il discovery OIDC semplifica la configurazione, ma rende critico il corretto allineamento di `KC_HOSTNAME` dietro reverse proxy.
---
id: term-kc-client
kind: term
title: "Client (Keycloak)"
aliases: ["OIDC Client", "SAML SP", "Keycloak Client"]
tech: ["keycloak"]
tags: ["keycloak", "client", "oidc"]
links: ["term-kc-realm", "term-kc-pkce", "term-kc-client-credentials"]
sources:
  - title: "Documentazione ufficiale — Client (Keycloak)"
    url: https://www.keycloak.org/docs/latest/server_admin/#_clients
last_reviewed: 2026-12-17
---

Entità registrata in un realm che richiede a Keycloak l'autenticazione degli utenti o l'emissione di token per accedere a servizi protetti.

## Esempio

Una SPA React è registrata come client pubblico con PKCE S256 e redirect URI puntuali; un microservizio backend è un client confidenziale con autenticazione del client.

## Rilevanza operativa

Redirect URI errati bloccano il login; client secret scaduti o ruotati senza coordinamento causano errori di token acquisition in cascata.
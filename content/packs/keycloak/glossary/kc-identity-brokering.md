---
id: term-kc-identity-brokering
kind: term
title: "Identity Brokering"
aliases: ["IdP Brokering", "Identity Broker"]
tech: ["keycloak"]
tags: ["keycloak", "brokering", "idp", "federation"]
links: ["term-kc-federation", "term-kc-oidc", "UNI-KC-007"]
sources:
  - title: "Documentazione ufficiale — Identity Brokering"
    url: https://www.keycloak.org/docs/latest/server_admin/#_identity_broker
last_reviewed: 2026-12-17
---

Capacità di Keycloak di delegare l'autenticazione a uno o più Identity Provider esterni (OIDC o SAML, es. Entra ID, Okta, SPID) mantenendo un'unica interfaccia verso le applicazioni interne.

## Esempio

Le applicazioni parlano solo OIDC con Keycloak, mentre Keycloak federa gli utenti corporate tramite un IdP SAML esterno.

## Rilevanza operativa

Se l'IdP esterno è irraggiungibile o cambia certificato/redirect URI, gli utenti federati non accedono: mantenere una procedura di diagnosi rapida (`UNI-KC-007`) e un accesso break-glass controllato.
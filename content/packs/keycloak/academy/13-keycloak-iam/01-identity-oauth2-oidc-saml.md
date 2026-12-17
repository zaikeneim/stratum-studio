---
id: kc-01-identity-oauth2-oidc-saml
kind: lesson
title: Identity fundamentals, OAuth 2.0, OpenID Connect e SAML 2.0
track: track-keycloak
order: 1
level: base
skill_level: L1
diataxis: explanation
tech: [keycloak]
tags: [iam, oauth2, oidc, saml, authentication, authorization]
links: [term-kc-authentication, term-kc-authorization, term-kc-oauth2, term-kc-oidc, term-kc-saml]
sources:
  - title: RFC 6749 — The OAuth 2.0 Authorization Framework
    url: https://datatracker.ietf.org/doc/html/rfc6749
  - title: OpenID Connect Core 1.0
    url: https://openid.net/specs/openid-connect-core-1_0.html
  - title: Keycloak — Server Administration Guide
    url: https://www.keycloak.org/docs/latest/server_admin/
---

## Obiettivi

Distinguere autenticazione e autorizzazione, scegliere correttamente tra OAuth 2.0, OpenID Connect (OIDC) e SAML 2.0 e comprendere il ruolo di Keycloak come Authorization Server e Identity Provider centralizzato.

## Concetti

- **Authentication (AuthN)**: verificare chi è l'identità (utente o servizio).
- **Authorization (AuthZ)**: determinare quali operazioni quell'identità può eseguire su una risorsa.
- **OAuth 2.0**: protocollo di *delegated authorization* (emette Access Token per accedere a API). Da solo **non** è un protocollo di autenticazione utente.
- **OpenID Connect (OIDC)**: strato di identità sopra OAuth 2.0 che introduce l'**ID Token** (JWT firmato), l'endpoint `/userinfo` e il discovery document `/.well-known/openid-configuration`.
- **SAML 2.0**: protocollo basato su XML/asserzioni firmate ancora diffuso in federazioni enterprise, portali B2B e applicazioni legacy.

## Scelta del protocollo in produzione

| Scenario | Protocollo raccomandato | Motivo operativo |
|---|---|---|
| SPA, mobile app, API REST/GraphQL | OIDC + Authorization Code con PKCE (S256) | Token JWT verificabili offline tramite JWKS, standard moderno e leggero |
| Comunicazione machine-to-machine | OAuth 2.0 Client Credentials | Nessun utente interattivo; identità del client protetta da secret o mTLS/JWT |
| Portali enterprise / federazioni corporate esistenti | SAML 2.0 | Compatibilità con IdP corporate e Service Provider legacy |

## Errori comuni

- Usare l'ID Token al posto dell'Access Token per chiamare API backend.
- Validare solo la scadenza (`exp`) di un JWT senza verificare firma crittografica, `iss` (issuer) e `aud` (audience).
- Confondere un ruolo applicativo generico con un controllo di autorizzazione a livello di risorsa.

## Autovalutazione

1. Perché OAuth 2.0 da solo non basta per autenticare un utente?
2. Qual è la differenza tra `ID Token` e `Access Token`?
3. In quale contesto aziendale ha ancora senso configurare un client SAML 2.0 su Keycloak?
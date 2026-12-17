---
id: kc-03-tokens-pkce-exchange
kind: lesson
title: Token validation, PKCE, Client Credentials e Token Exchange
track: track-keycloak
order: 3
level: intermedio
skill_level: L2
diataxis: explanation
prerequisites: [kc-02-architecture-realm-client-roles]
compatible_versions:
  - "Keycloak 26.2+ (Standard Token Exchange V2, RFC 8693)"
  - "Keycloak 25.x – 26.1 (solo Legacy Token Exchange V1, feature preview)"
tech: [keycloak]
tags: [jwt, jwks, pkce, client-credentials, token-exchange]
links: [term-kc-jwt, term-kc-jwks, term-kc-pkce, term-kc-client-credentials, term-kc-token-exchange, term-kc-audience, term-kc-issuer, UNI-KC-003, UNI-KC-008]
sources:
  - title: Keycloak — Token Exchange (Standard V2 vs Legacy V1)
    url: https://www.keycloak.org/securing-apps/token-exchange
  - title: RFC 8693 — OAuth 2.0 Token Exchange
    url: https://datatracker.ietf.org/doc/html/rfc8693
  - title: RFC 7636 — Proof Key for Code Exchange (PKCE)
    url: https://datatracker.ietf.org/doc/html/rfc7636
---

## Obiettivi

Implementare correttamente i flussi OAuth 2.0/OIDC in produzione e verificare la compatibilità per versione di **Token Exchange** prima di progettare catene di microservizi.

## Flussi principali

1. **Authorization Code + PKCE (S256)**: standard obbligatorio per SPA, mobile e app web moderne. Il `code_verifier` resta sul client e impedisce il riuso di un authorization code intercettato.
2. **Client Credentials**: autenticazione servizio-a-servizio senza contesto utente. Preferire `private_key_jwt` o mTLS rispetto a client secret statici a lunga scadenza.
3. **Refresh Token**: consente di rinnovare Access Token a vita breve (es. 5 minuti) senza riloggare l'utente; abilitare rotazione/revoca dove richiesto.

## Validazione rigorosa dei token

Un Resource Server deve verificare **tutti** questi elementi:
- Firma crittografica tramite chiave pubblica `kid` dal JWKS del realm (con caching e refresh controllato su `kid` sconosciuto).
- `iss` uguale all'issuer pubblico atteso del realm.
- `aud` contenente il client/servizio destinatario (evita il riuso di token destinati ad altre API).
- `exp` (non scaduto) e `nbf` (clock skew limitato).

## Token Exchange — Attenzione alla versione di Keycloak

Verificare sempre la versione reale del cluster prima di progettare Token Exchange:
- **Keycloak 26.2+**: **Standard Token Exchange (V2)** conforme a RFC 8693 (scambio interno-interno tra client del realm con controllo esplicito su scope/audience) è **supported/GA**, distinto dal vecchio meccanismo.
- **Keycloak <= 26.1 / Legacy Token Exchange V1**: feature in *preview* (`--features=token-exchange,admin-fine-grained-authz`) basata su Fine-Grained Admin Permissions V1; ha semantica e configurazione differenti e **non** va confusa con V2 durante un upgrade.

## Errori comuni

- Disabilitare il controllo `aud` sui microservizi, rendendo un token di un'API spendibile su tutte le altre.
- Progettare un'architettura basata su Legacy Token Exchange V1 senza pianificare la migrazione a Standard Token Exchange V2 in Keycloak 26.2+.

## Autovalutazione

1. Quali quattro controlli minimi deve eseguire un backend su ogni Access Token JWT?
2. Qual è la differenza tra Standard Token Exchange V2 (Keycloak 26.2+) e Legacy Token Exchange V1?
3. Perché un Access Token dovrebbe avere durata breve rispetto al Refresh Token?
---
id: kc-02-architecture-realm-client-roles
kind: lesson
title: Architettura Keycloak, Realm, Client, Ruoli e Authentication Flows
track: track-keycloak
order: 2
level: base
skill_level: L1
diataxis: explanation
prerequisites: [kc-01-identity-oauth2-oidc-saml]
tech: [keycloak]
tags: [keycloak, quarkus, realm, client, roles, flows]
links: [term-kc-realm, term-kc-client, term-kc-role, term-kc-realm-role, term-kc-client-role, term-kc-protocol-mapper]
sources:
  - title: Keycloak — Server Guides
    url: https://www.keycloak.org/guides
  - title: Keycloak — Managing Realms and Clients
    url: https://www.keycloak.org/docs/latest/server_admin/
---

## Obiettivi

Comprendere l'architettura Quarkus di Keycloak, isolare correttamente i domini tramite Realm e modellare Client, Ruoli, Gruppi, Protocol Mapper e Authentication Flows senza creare debito operativo.

## Architettura operativa (Quarkus)

Keycloak 20+ gira su **Quarkus**: le estensioni, il tipo di database (`KC_DB`), health e metrics si fissano a **build-time** (`kc.sh build`), mentre URL, credenziali e hostname si passano a **runtime** (`kc.sh start --optimized`).

- **Database relazionale (PostgreSQL)**: unica fonte di verità persistente per realm, client, utenti, ruoli, eventi e sessioni persistenti.
- **Infinispan**: cache distribuita per sessioni attive, cache realm/utenti e protezione brute-force tra repliche.
- **Management Interface (porta 9000, Keycloak 25+)**: separa `/health/*` e `/metrics` dal traffico applicativo sulla porta 8080.

## Modello logico

- **Realm**: confine di isolamento amministrativo e crittografico (chiavi JWKS, utenti, client, sessioni). Il realm `master` va usato **solo** per l'amministrazione dei realm applicativi, mai per gli utenti finali.
- **Client**: applicazione che delega login o richiede token. Può essere `public` (SPA/mobile, senza secret, PKCE obbligatorio) o `confidential` (backend/BFF con autenticazione del client).
- **Ruoli e Gruppi**: i *realm role* valgono sull'intero realm; i *client role* sono confinati al singolo servizio. I *group* raggruppano utenti e attributi/ruoli condivisi.
- **Protocol Mapper**: proietta attributi e ruoli nei claim del token (`aud`, `roles`, `groups`). Attenzione alla dimensione del token: troppi claim causano errori `431 Request Header Fields Too Large` su proxy e Ingress.
- **Authentication Flows**: pipeline personalizzabile di step (es. password + WebAuthn/OTP + condizioni di rete) eseguita durante login o brokering.

## Errori comuni

- Usare il realm `master` per le applicazioni di produzione.
- Configurare `redirectUris: ["*"]` o `webOrigins: ["*"]`, aprendo vulnerabilità di open redirect e furto token.
- Duplicare lo stesso ruolo come realm role e client role senza convenzione di naming.

## Autovalutazione

1. Perché gli utenti applicativi non devono risiedere nel realm `master`?
2. Quale rischio operativo introduce l'accumulo incontrollato di ruoli e gruppi nei Protocol Mapper?
3. Che differenza passa tra un client `public` e un client `confidential`?
---
id: "UNI-KC-005"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Fallimento rotazione certificati TLS o chiavi di firma realm"
domain: "keycloak/security"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "tls", "certificates", "jwks", "rotation", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Per rotazione TLS pianificata ripristinare il certificato precedente ancora valido sul proxy; per chiavi di firma realm non revocate per compromissione ripristinare la priorità della chiave precedente finché tutti i SP SAML sono aggiornati."
sources: [{"title": "Keycloak — Realm Keys", "url": "https://www.keycloak.org/docs/latest/server_admin/#_realm_keys"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Certificate or signing key rotation failure", "start": "layer", "nodes": [{"id": "layer", "question": "Il fallimento avviene a livello di handshake TLS sull endpoint HTTPS?", "command": "kc-oidc-discovery", "answers": [{"label": "Sì", "outcome": "Verificare scadenza certificato, catena CA intermedia e truststore dei client su reverse proxy/cert-manager."}, {"label": "No", "next": "jwks"}]}, {"id": "jwks", "question": "Le chiavi JWKS del realm mostrano sia la nuova chiave attiva sia la precedente in stato passive?", "command": "kc-jwks-check", "answers": [{"label": "No", "outcome": "Chiave precedente rimossa prematuramente: verificare invalidazione sessioni/cache JWKS e attendere o forzare il rinnovo dei token."}, {"label": "Sì", "outcome": "Forzare il refresh della cache JWKS sui Resource Server che non aggiornano automaticamente su kid sconosciuto."}]}]}
---

## Scopo

Ripristinare fiducia TLS e validazione firme JWT/SAML in seguito a rotazione di certificati o chiavi crittografiche.

## Quando usarla

I client falliscono con errori TLS (x509, PKIX path building failed) oppure i servizi rifiutano firme JWT/asserzioni SAML subito dopo una rotazione.

## Checklist preliminare

- [ ] Distinguere rotazione certificato TLS (trasporto) da rotazione chiavi di firma del realm (JWKS/SAML).
- [ ] Stato cert-manager / proxy TLS verificato.
- [ ] Impatto su client SAML esterni verificato (i SP SAML spesso cachano staticamente il certificato IdP).

## Procedura

1. Testare l'endpoint HTTPS con kc-oidc-discovery per confermare la validità del certificato TLS e della catena intermedia.
2. Controllare le chiavi pubbliche del realm con kc-jwks-check: durante una rotazione pulita la nuova chiave è ACTIVE (priorità alta) e la vecchia resta PASSIVE finché tutti i token emessi scadono.
3. Per i client SAML, verificare se il Service Provider esterno richiede l'importazione manuale dei nuovi metadati/certificati.
4. Controllare i truststore Java/Node.js interni in caso di CA aziendale privata.

## Output atteso e interpretazione

Handshake TLS valido senza avvisi di catena incompleta e endpoint JWKS coerente con i kid emessi.

## Errori frequenti

- Eliminare subito la vecchia chiave del realm invece di lasciarla in stato PASSIVE per almeno la durata massima dei token attivi.
- Ruotare il certificato SAML senza finestra dual-cert concordata con i partner esterni.

## Verifiche finali e criteri di successo

1. Discovery e JWKS rispondono via HTTPS senza errori TLS. 2. Login OIDC e SAML e chiamate API autenticate completano con successo.

## Rollback

Per rotazione TLS pianificata ripristinare il certificato precedente ancora valido sul proxy; per chiavi di firma realm non revocate per compromissione ripristinare la priorità della chiave precedente finché tutti i SP SAML sono aggiornati.

## Escalation

Escalare a PKI/Security per certificati CA aziendali e ai referenti dei partner esterni per metadata SAML.
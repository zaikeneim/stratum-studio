---
id: "UNI-KC-007"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Identity Provider esterno (brokering) non disponibile"
domain: "keycloak/brokering"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "idp", "brokering", "federation", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile: procedura di diagnosi in sola lettura."
sources: [{"title": "Keycloak — Integrating Identity Providers", "url": "https://www.keycloak.org/docs/latest/server_admin/#_identity_broker"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "External IdP unavailable", "start": "kc", "nodes": [{"id": "kc", "question": "Keycloak risponde normalmente per utenti locali non federati?", "command": "kc-oidc-discovery", "answers": [{"label": "No", "outcome": "Problema generale su Keycloak: seguire UNI-KC-001."}, {"label": "Sì", "outcome": "Guasto isolato all IdP esterno o alla connettività egress (DNS, firewall, proxy, scadenza credenziali/certificati broker)."}]}]}
---

## Scopo

Diagnosticare fallimenti di login federato (Identity Brokering) separando guasti di Keycloak da indisponibilità o cambi configurazione dell'IdP esterno.

## Quando usarla

Solo gli utenti che accedono tramite pulsante SSO corporate/esterno ricevono errori Unexpected error when authenticating with identity provider o timeout.

## Checklist preliminare

- [ ] Alias dell'IdP esterno e protocollo (OIDC o SAML) identificati.
- [ ] Verificare se gli utenti locali/altri IdP funzionano.
- [ ] Stato del servizio esterno (status page partner) verificato.

## Procedura

1. Verificare che Keycloak stesso sia sano (kc-health-check, kc-oidc-discovery).
2. Leggere i log Keycloak (k8s-logs / kc-container-logs) filtrando per l'alias dell'IdP: distinguere timeout egress/DNS, errore TLS, invalid_client (secret scaduto lato IdP esterno) o firma SAML non valida.
3. Verificare eventuali NetworkPolicy egress o proxy HTTP di uscita che bloccano il token exchange back-channel verso l'IdP.
4. Comunicare l'impatto circoscritto agli utenti federati; non disabilitare controlli di firma/TLS.

## Output atteso e interpretazione

Causa isolata tra rete egress, credenziali/certificati del broker o indisponibilità del provider esterno.

## Errori frequenti

- Confondere un outage dell'IdP esterno con un outage di Keycloak e riavviare inutilmente il cluster Keycloak.
- Dimenticare la scadenza annuale del client secret registrato sull'IdP aziendale (es. Entra ID).

## Verifiche finali e criteri di successo

1. Login di test tramite IdP esterno completato fino al callback sul realm. 2. Nessun errore broker nei log.

## Rollback

Non applicabile: procedura di diagnosi in sola lettura.

## Escalation

Contattare l'amministratore dell'Identity Provider esterno con timestamp UTC, correlation ID ed esatto codice errore OIDC/SAML.
---
id: "UNI-KC-008"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Fallimento Token Exchange (RFC 8693)"
domain: "keycloak/tokens"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "token-exchange", "rfc8693", "oauth2", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile: procedura di diagnosi in sola lettura."
sources: [{"title": "Keycloak — Token Exchange", "url": "https://www.keycloak.org/securing-apps/token-exchange"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Token Exchange failure", "start": "ver", "nodes": [{"id": "ver", "question": "La versione Keycloak e le feature abilitate corrispondono al modello usato (Standard V2 in 26.2+ vs Legacy V1)?", "command": "kc-show-config", "answers": [{"label": "No", "outcome": "Allineare feature/configurazione alla versione reale: in 26.2+ Standard Token Exchange V2 è distinto da Legacy V1."}, {"label": "Sì", "next": "client"}]}, {"id": "client", "question": "Il client richiedente ha il permesso di scambio e lo scope/audience target correttamente configurati?", "command": "kc-kcadm-list-clients", "answers": [{"label": "No", "outcome": "Configurare Standard Token Exchange sul client richiedente e verificare scope/audience del client target."}, {"label": "Sì", "outcome": "Verificare nei log Keycloak se il subject_token è scaduto, privo di audience richiesta o appartenente a un realm/utente non ammesso."}]}]}
---

## Scopo

Diagnosticare errori ccess_denied, invalid_request o unsupported_grant_type durante richieste di OAuth 2.0 Token Exchange tra microservizi.

## Quando usarla

Un servizio intermedio non riesce a scambiare un subject_token su /token con grant_type=urn:ietf:params:oauth:grant-type:token-exchange.

## Checklist preliminare

- [ ] Versione esatta di Keycloak verificata (distinzione critica tra Keycloak <= 26.1 Legacy V1 e 26.2+ Standard V2).
- [ ] Client richiedente (client_id) e udience/equested_token_type identificati.
- [ ] Log Keycloak in livello adeguato accessibili.

## Procedura

1. Eseguire kc-show-config per verificare la versione Keycloak e le feature attive (evitando di assumere che Legacy V1 e Standard V2 siano intercambiabili).
2. Ispezionare il client richiedente e il client target (kc-kcadm-list-clients) verificando l'abilitazione di Token Exchange, tipo client confidenziale e mapping audience/scope.
3. Controllare nei log Keycloak il motivo esatto del rifiuto (es. subject_token scaduto, audience non autorizzata, utente/sessione non valida).
4. Validare la richiesta contro RFC 8693 (subject_token, subject_token_type, udience, scope).

## Output atteso e interpretazione

Lo scambio restituisce un nuovo Access Token con ud limitata al servizio target e sub coerente.

## Errori frequenti

- Seguire guide di Legacy Token Exchange V1 su Keycloak 26.2+ configurato per Standard Token Exchange V2 (o viceversa).
- Concedere permessi di scambio wildcard verso tutti i client del realm.

## Verifiche finali e criteri di successo

1. Richiesta Token Exchange restituisce HTTP 200 con claim ud e scope attesi. 2. Il servizio target accetta il token scambiato.

## Rollback

Non applicabile: procedura di diagnosi in sola lettura.

## Escalation

Coinvolgere il team IAM e gli sviluppatori dei due microservizi per verificare scope e modello di delega.
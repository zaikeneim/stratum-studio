---
id: "UNI-KC-003"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Token non valido (invalid_token / HTTP 401-403) dopo deployment"
domain: "keycloak/tokens"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "jwt", "401", "403", "invalid_token", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Se il problema nasce da un cambio applicativo o di mapper appena applicato, eseguire il rollback controllato della release o ripristinare il mapper documentato."
sources: [{"title": "Keycloak — Securing Applications", "url": "https://www.keycloak.org/docs/latest/securing_apps/"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Invalid token after deployment", "start": "jwks", "nodes": [{"id": "jwks", "question": "Il kid nell header JWT è presente nell endpoint JWKS del realm?", "command": "kc-jwks-check", "answers": [{"label": "No", "outcome": "Chiave di firma ruotata/rimossa o realm/ambiente errato: seguire UNI-KC-005 e verificare cache JWKS dell app."}, {"label": "Sì", "next": "iss"}]}, {"id": "iss", "question": "Il claim iss del token coincide carattere per carattere con l issuer atteso dall applicazione?", "command": "kc-oidc-discovery", "answers": [{"label": "No", "outcome": "Disallineamento issuer/hostname/proxy: seguire UNI-KC-006."}, {"label": "Sì", "outcome": "Verificare claim aud (Audience Protocol Mapper), scadenza exp/clock skew e ruoli richiesti dall endpoint applicativo."}]}]}
---

## Scopo

Identificare la causa esatta di errori invalid_token, HTTP 401 o HTTP 403 emersi dopo un deployment applicativo o una modifica di configurazione Keycloak.

## Quando usarla

Dopo un rilascio le API rifiutano token appena emessi con HTTP 401/403 nonostante Keycloak sia attivo.

## Checklist preliminare

- [ ] Esempio di risposta/log del Resource Server raccolto (senza copiare token reali nei ticket).
- [ ] Differenze di configurazione dell'ultimo deploy identificate.
- [ ] Realm e client interessati noti.

## Procedura

1. Verificare il documento OIDC discovery (kc-oidc-discovery) e confrontare il campo issuer con quello configurato nell'applicazione.
2. Verificare le chiavi pubbliche JWKS (kc-jwks-check) e assicurarsi che il kid del token sia presente e attivo.
3. Ispezionare il client e i suoi Protocol Mapper (kc-kcadm-list-clients) verificando che il claim ud e i ruoli attesi siano ancora emessi.
4. Controllare eventuali disallineamenti di orologio (NTP) tra nodi Keycloak e nodi applicativi.

## Output atteso e interpretazione

Issuer, kid JWKS, ud e ruoli emessi dal realm coincidono esattamente con quanto validato dal Resource Server.

## Errori frequenti

- Incollare JWT di produzione completi su siti esterni di decoding online (rischio esfiltrazione sessioni).
- Disabilitare la verifica ud o iss come workaround.

## Verifiche finali e criteri di successo

1. Richiesta API autenticata restituisce HTTP 200. 2. Tasso 401/403 torna ai valori di baseline.

## Rollback

Se il problema nasce da un cambio applicativo o di mapper appena applicato, eseguire il rollback controllato della release o ripristinare il mapper documentato.

## Escalation

Coinvolgere il team applicativo per mismatch ud/ruoli e il team IAM/Platform per problemi di chiavi o hostname.
---
id: "UNI-KC-004"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Fallimento rotazione client secret"
domain: "keycloak/security"
category: "remediation"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "client-secret", "rotation", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Se il nuovo secret non è propagabile in tempi brevi e la rotazione era pianificata (non da compromissione), riallineare temporaneamente lo store sul valore attivo corrente o completare il rollout atomico; in caso di compromissione **non** tornare al secret compromesso."
sources: [{"title": "Keycloak — Client Authentication", "url": "https://www.keycloak.org/docs/latest/server_admin/#_client-credentials"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Client secret rotation failure", "start": "client", "nodes": [{"id": "client", "question": "Il client interessato è confidential e abilitato nel realm corretto?", "command": "kc-kcadm-list-clients", "answers": [{"label": "No", "outcome": "Verificare realm, clientId e tipo di client."}, {"label": "Sì", "outcome": "Verificare propagazione del nuovo Secret su Secret Manager/Kubernetes e riavvio controllato dei Pod che tengono il vecchio valore in memoria."}]}]}
---

## Scopo

Ripristinare la coerenza tra client secret rigenerato in Keycloak e credenziali lette dai client confidenziali o BFF.

## Quando usarla

Dopo una rotazione di credenziali uno o più servizi falliscono lo scambio su /token con unauthorized_client o invalid_client.

## Checklist preliminare

- [ ] Client ID e servizi consumatori censiti.
- [ ] Sistema di distribuzione segreti (Vault / AWS Secrets Manager / External Secrets) identificato.
- [ ] Finestra di intervento o canale incidente attivo.

## Procedura

1. Verificare lo stato del client su Keycloak (kc-kcadm-list-clients) senza stampare il secret nei log.
2. Controllare che il secret nello store esterno (Vault/Secrets Manager) sia sincronizzato con il Secret Kubernetes del workload.
3. Verificare se il workload carica il secret solo allo startup: in tal caso eseguire un rollout restart controllato (k8s-rollout-restart) dopo aver confermato il Secret aggiornato.
4. Per evitare futuri outage, abilitare la policy di rotazione dual-secret (secret precedente valido durante la finestra di transizione) o migrare a private_key_jwt.

## Output atteso e interpretazione

I servizi confidenziali ottengono nuovamente token su /token con HTTP 200 e zero errori invalid_client.

## Errori frequenti

- Rigenerare il secret una seconda volta mentre i Pod stanno ancora sincronizzando la prima rotazione.
- Scrivere il client secret in chiaro in manifest YAML o ConfigMap.

## Verifiche finali e criteri di successo

1. Endpoint /token restituisce HTTP 200 per il client. 2. Nessun errore invalid_client nei log Keycloak e applicativi.

## Rollback

Se il nuovo secret non è propagabile in tempi brevi e la rotazione era pianificata (non da compromissione), riallineare temporaneamente lo store sul valore attivo corrente o completare il rollout atomico; in caso di compromissione **non** tornare al secret compromesso.

## Escalation

Coinvolgere Security/IAM se la rotazione era legata a sospetta compromissione delle credenziali.
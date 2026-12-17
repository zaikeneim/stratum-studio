---
id: "UNI-KC-006"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Disallineamento issuer / hostname / reverse proxy"
domain: "keycloak/networking"
category: "diagnosis"
risk: "read-only"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "hostname", "proxy", "issuer", "redirect", "incident"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "Non applicabile per la fase diagnostica; eventuali modifiche ai manifest del Deployment seguono rollout e rollback standard Helm/Kubernetes."
sources: [{"title": "Keycloak — Configuring the Hostname (v2)", "url": "https://www.keycloak.org/server/hostname"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
decision_tree: {"title": "Issuer or hostname mismatch", "start": "wellknown", "nodes": [{"id": "wellknown", "question": "Il campo issuer in .well-known usa https:// e il dominio pubblico corretto?", "command": "kc-oidc-discovery", "answers": [{"label": "No", "next": "cfg"}, {"label": "Sì", "outcome": "Hostname Keycloak coerente: verificare issuer-uri configurato nei singoli servizi (split-horizon)."}]}, {"id": "cfg", "question": "kc.sh show-config mostra KC_HOSTNAME e KC_PROXY_HEADERS allineati al reverse proxy?", "command": "kc-show-config", "answers": [{"label": "No", "outcome": "Correggere KC_HOSTNAME (URL HTTPS completo) e KC_PROXY_HEADERS=xforwarded nella configurazione del deployment."}, {"label": "Sì", "outcome": "Verificare che l Ingress o reverse proxy inoltri correttamente X-Forwarded-Host e X-Forwarded-Proto."}]}]}
---

## Scopo

Risolvere errori di invalid issuer, loop di redirect HTTPS/HTTP e pagine login con risorse caricate su http:// dietro reverse proxy o Ingress.

## Quando usarla

.well-known/openid-configuration espone http:// invece di https://, un hostname interno Kubernetes, oppure i login falliscono con mixed-content / redirect loop.

## Checklist preliminare

- [ ] URL pubblico atteso del realm confermato.
- [ ] Tipo di reverse proxy (Ingress NGINX, ALB, Traefik, HAProxy) noto.
- [ ] Versione Keycloak verificata (Hostname v2 in 25+ usa KC_HOSTNAME come URL o host esplicito e KC_PROXY_HEADERS).

## Procedura

1. Interrogare kc-oidc-discovery e controllare issuer, uthorization_endpoint, 	oken_endpoint e jwks_uri.
2. Eseguire kc-show-config per ispezionare kc.hostname, kc.hostname-strict, kc.proxy-headers e kc.http-enabled.
3. Verificare la configurazione dell'Ingress/proxy assicurandosi che inoltri X-Forwarded-Proto: https e X-Forwarded-Host e sovrascriva eventuali header spoofati dall'esterno.
4. Allineare i Resource Server sullo stesso issuer pubblico.

## Output atteso e interpretazione

Tutti gli URL in .well-known/openid-configuration usano https:// e il dominio pubblico atteso.

## Errori frequenti

- Usare il vecchio parametro deprecato KC_PROXY=edge su Keycloak 25/26 invece di KC_PROXY_HEADERS=xforwarded + KC_HTTP_ENABLED=true.
- Disabilitare hostname-strict in produzione esponendo Keycloak a host-header poisoning.

## Verifiche finali e criteri di successo

1. .well-known/openid-configuration coerente. 2. Login browser completato senza redirect loop. 3. API validano il claim iss.

## Rollback

Non applicabile per la fase diagnostica; eventuali modifiche ai manifest del Deployment seguono rollout e rollback standard Helm/Kubernetes.

## Escalation

Coinvolgere il team Platform/Networking se il Load Balancer o WAF modifica o rimuove gli header X-Forwarded-*.
---
id: "UNI-KC-009"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "doc-verified"
version: "1.0.0"
last_reviewed: "2026-12-17"
title: "Backup e Disaster Recovery di Keycloak (DB + configurazione + verifica OIDC)"
domain: "keycloak/backup-dr"
category: "dr"
risk: "write"
environments: ["lab", "dev", "staging", "prod"]
versions: ["Keycloak 25.0+ / 26.x (Quarkus)"]
tech: ["keycloak", "kubernetes", "postgresql"]
tags: ["keycloak", "backup", "restore", "dr", "postgresql"]
permissions: ["get, list su pods, services, endpointslices, ingresses, events nel namespace Keycloak", "accesso HTTP agli endpoint OIDC e management 9000"]
prerequisites: ["Contesto kubectl corretto e nome del realm/host pubblico identificati"]
rollback: "In caso di test DR in ambiente isolato, smontare il namespace/database di test; in DR reale, conservare intatto lo snapshot del backup originale prima di qualsiasi secondo tentativo."
sources: [{"title": "Keycloak — Importing and Exporting Realms", "url": "https://www.keycloak.org/server/importExport"}, {"title": "Keycloak Documentation", "url": "https://www.keycloak.org/documentation"}]
---

## Scopo

Eseguire backup coerente e ripristino completo di Keycloak in ambiente di recovery, distinguendo chiaramente il backup del database PostgreSQL dal realm export parziale.

## Quando usarla

Durante test periodici di Disaster Recovery, prima di un upgrade major/minor con migrazione Liquibase, oppure in seguito a perdita di cluster/database.

## Checklist preliminare

- [ ] Chiarito che kc.sh export è solo un export parziale di configurazione e **NON** sostituisce il backup PostgreSQL.
- [ ] Inventario completo pronto: backup PostgreSQL (basebackup + WAL / dump consistente), immagine container con provider/temi, manifest Kubernetes, segreti esterni, certificati TLS, DNS/reverse proxy.
- [ ] Ambiente target isolato confermato prima di ogni test di restore.

## Procedura

1. **Backup completo (preventivo)**:
   - Eseguire backup PostgreSQL verificato (pg-basebackup + WAL archiving per PITR o pg-dump consistente + pg-globals).
   - Archiviare l'export dichiarativo del realm (kc-realm-export) come documentazione/audit complementare (fuori dal repo pubblico).
   - Verificare che Dockerfile/immagine con custom provider e temi, manifest Kubernetes e riferimenti ai segreti/certificati siano versionati.
2. **Sequenza di ripristino (DR)**:
   - Ripristinare rete, DNS, segreti esterni e certificati TLS.
   - Ripristinare il database PostgreSQL al punto di recovery (RPO) e verificarne integrità e conteggi (UNI-PG-001 / pg-restore).
   - Distribuire la stessa versione dell'immagine Keycloak (con provider e temi) puntata al DB ripristinato in modalità --optimized.
   - Verificare la connettività verso eventuali Identity Provider esterni e User Federation (LDAP).
3. **Smoke test funzionale OIDC**:
   - Verificare /health/live, /health/ready (kc-health-check), .well-known/openid-configuration (kc-oidc-discovery) e JWKS (kc-jwks-check).
   - Eseguire un login OIDC completo e una chiamata API autenticata su un client di verifica.

## Output atteso e interpretazione

Database ripristinato, Keycloak READY, endpoint OIDC/JWKS coerenti con l'hostname target e login end-to-end riuscito.

## Errori frequenti

- Affidarsi unicamente a kc.sh export scoprendo in DR che mancano utenti, hash password, chiavi di firma, custom provider JAR o temi.
- Avviare una versione di Keycloak più recente sul backup DB prima del necessario, innescando migrazioni Liquibase non richieste.

## Verifiche finali e criteri di successo

1. Tempo di ripristino misurato confrontato con RTO obiettivo. 2. Discovery OIDC, JWKS e login di prova positivi. 3. Nessun errore critico nei log di avvio.

## Rollback

In caso di test DR in ambiente isolato, smontare il namespace/database di test; in DR reale, conservare intatto lo snapshot del backup originale prima di qualsiasi secondo tentativo.

## Escalation

Coinvolgere DBA, Platform/Security e owner degli Identity Provider federati se il restore richiede aggiornamento di callback URL o certificati partner.
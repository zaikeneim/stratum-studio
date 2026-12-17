---
id: term-kc-federation
kind: term
title: "User Federation"
aliases: ["LDAP Federation", "Kerberos Federation"]
tech: ["keycloak"]
tags: ["keycloak", "federation", "ldap"]
links: ["term-kc-user", "term-kc-identity-brokering"]
sources:
  - title: "Documentazione ufficiale — User Federation"
    url: https://www.keycloak.org/docs/latest/server_admin/#_user-storage-federation
last_reviewed: 2026-12-17
---

Integrazione diretta di Keycloak con store utenti esterni come LDAP o Active Directory tramite User Storage SPI, per autenticare utenti e sincronizzarne attributi e gruppi.

## Esempio

Keycloak valida le password contro Active Directory tramite LDAPS e importa periodicamente i gruppi aziendali in modalità read-only.

## Rilevanza operativa

Latenza o indisponibilità del server LDAP rallentano tutti i login; configurare timeout espliciti, pool connessioni LDAPS e monitorare gli errori di sincronizzazione.
---
id: pe-14-security
kind: lesson
title: "14 · Sicurezza operativa"
track: track-00
order: 14
level: avanzato
skill_level: L3
diataxis: tutorial
tech: [production-engineering]
links: [term-idempotenza, term-infrastructure-as-code]
last_reviewed: 2026-12-17
---

## Obiettivi

- Applicare least privilege a persone, servizi e pipeline.
- Gestire i segreti senza esporli in codice, log o documenti.
- Ridurre la superficie esposta dell'infrastruttura.

## Concetti

Principi:

- **Least privilege**: ruoli minimi, accessi temporanei per le operazioni privilegiate, nessuna credenziale condivisa.
- **Segreti**: in un secret manager (Vault, AWS Secrets Manager), ruotati, mai in Git, nei comandi o negli export. Su Kubernetes i Secret sono solo codificati in base64: servono cifratura a riposo e RBAC.
- **Rete**: NetworkPolicy default-deny, nessun database esposto pubblicamente, TLS fra servizi.
- **Supply chain**: immagini da registri fidati, scansione delle vulnerabilità, dipendenze aggiornate.
- **Audit**: chi ha fatto cosa, quando, con quale identità.

## Scenario

Un file `.env` con la password del database di produzione è finito in un repository Git condiviso con un fornitore.

## Esercitazione

1. Elenca i passi di risposta: revoca, rotazione, verifica degli accessi, rimozione dalla cronologia.
2. Censisci dove vivono oggi i segreti e chi può leggerli.
3. Definisci una NetworkPolicy default-deny per un namespace.
4. Verifica con la scansione dei segreti di Infrastructure Studio i file del workspace.

## Laboratorio

Infrastructure Studio rileva segreti in chiaro nei file; Configuration Studio genera manifest che usano solo `secretKeyRef`.

## Errori comuni

- Cancellare il file e pensare di aver risolto: la credenziale va ruotata.
- Credenziali amministrative nelle pipeline.
- Segreti incollati in ticket, chat o runbook.

## Decisioni e trade-off

- Accessi just-in-time aumentano la sicurezza ma rallentano gli interventi urgenti: prevedi una procedura di emergenza tracciata.
- Rotazione frequente riduce l'esposizione ma richiede applicazioni capaci di ricaricare le credenziali.

## Checklist

- [ ] Segreti in secret manager
- [ ] Rotazione definita
- [ ] RBAC minimo
- [ ] Default-deny di rete
- [ ] Audit attivo

## Deliverable

Inventario dei segreti e piano di riduzione dei privilegi.

## Runbook e approfondimenti

I runbook universali non contengono mai credenziali: usano variabili e riferimenti a secret manager.

## Glossario

- Infrastructure as Code (`term-infrastructure-as-code`)

## Autovalutazione

1. Perché cancellare un segreto da Git non basta?
2. Cosa protegge e cosa non protegge un Secret Kubernetes?
3. Cos'è un accesso just-in-time?

---
id: pe-13-incident-management
kind: lesson
title: "13 · Incident management"
track: track-00
order: 13
level: intermedio
skill_level: L3
diataxis: incident-response
tech: [production-engineering]
links: [UNI-INC-001, UNI-INC-002, UNI-K8S-001, term-blast-radius, term-crashloopbackoff, term-readiness-probe]
last_reviewed: 2026-12-17
---

## Obiettivi

- Gestire un incidente con ruoli chiari e comunicazione regolare.
- Privilegiare la mitigazione rispetto alla diagnosi completa.
- Chiudere ogni incidente con un post-mortem e azioni tracciate.

## Concetti

Ruoli di un incidente: **incident commander** (coordina e decide), **operations lead** (esegue), **communication lead** (aggiorna stakeholder e utenti), **scribe** (registra la timeline).

Flusso: rilevazione → dichiarazione e severità → mitigazione → risoluzione → post-mortem.

La mitigazione viene prima della causa: rollback, failover o disattivazione di una funzionalità riportano il servizio, poi si indaga. La timeline si scrive durante l'incidente, non dopo.

## Scenario

Alle 21:40 l'API risponde 503 al 60% delle richieste; tre persone stanno guardando log diversi senza coordinarsi e nessuno ha avvisato il supporto clienti.

## Esercitazione

1. Assegna i ruoli e dichiara la severità.
2. Segui l'albero decisionale di `UNI-K8S-001` per isolare l'anello guasto.
3. Scrivi due aggiornamenti per gli stakeholder a 15 minuti di distanza.
4. Redigi il post-mortem con timeline, cause e azioni.

## Laboratorio

Engineering Lab: incidente *HTTP 503* sul cluster kind locale; usa l'albero decisionale del runbook universale.

## Errori comuni

- Cercare la causa mentre il servizio è giù invece di mitigare.
- Nessun incident commander: tutti fanno tutto.
- Post-mortem che cerca un colpevole.

## Decisioni e trade-off

- Rollback immediato perde informazioni diagnostiche: salva log ed eventi prima, se costa poco.
- Dichiarare troppo spesso un incidente stanca; troppo raramente nasconde problemi: usa criteri di severità scritti.

## Checklist

- [ ] Ruoli assegnati
- [ ] Severità dichiarata
- [ ] Comunicazioni regolari
- [ ] Timeline registrata
- [ ] Post-mortem con azioni e owner

## Deliverable

Post-mortem dell'incidente simulato, con azioni nel backlog.

## Runbook e approfondimenti

`UNI-INC-001` (gestione dell'incidente), `UNI-INC-002` (post-mortem), `UNI-K8S-001` (HTTP 503).

## Glossario

- Blast radius (`term-blast-radius`)
- CrashLoopBackOff (`term-crashloopbackoff`)
- Readiness probe (`term-readiness-probe`)

## Autovalutazione

1. Perché la mitigazione viene prima della causa?
2. Cosa fa il communication lead?
3. Cosa rende un post-mortem blameless?

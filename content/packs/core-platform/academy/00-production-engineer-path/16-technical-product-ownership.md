---
id: pe-16-technical-product-ownership
kind: lesson
title: "16 · Technical Product Ownership"
track: track-00
order: 16
level: intermedio
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [term-error-budget]
last_reviewed: 2026-12-17
---

## Obiettivi

- Trattare la piattaforma come un prodotto con utenti interni.
- Tradurre problemi tecnici in valore e rischio di business.
- Gestire un backlog tecnico equilibrato.

## Concetti

Il Technical Product Owner definisce perché e cosa costruire, con chi e in che ordine. Per una piattaforma gli utenti sono i team applicativi: i loro problemi (rilasci lenti, ambienti difficili da ottenere, incidenti ricorrenti) sono i requisiti.

Strumenti: interviste agli utenti, metriche di adozione e soddisfazione, backlog con valore e costo stimati, criteri di accettazione verificabili.

Il debito tecnico entra nel backlog con il suo costo esplicito (incidenti, tempo perso, rischio), non come voce generica «refactoring».

## Scenario

Il backlog della piattaforma contiene 120 voci, metà senza descrizione; i team applicativi costruiscono in autonomia i propri script di rilascio perché quelli comuni non li soddisfano.

## Esercitazione

1. Intervista due team applicativi e raccogli i tre problemi principali di ciascuno.
2. Riscrivi cinque voci del backlog con problema, valore, criteri di accettazione.
3. Esprimi un debito tecnico in costo (ore, incidenti, rischio).
4. Proponi una metrica di adozione della piattaforma.

## Laboratorio

Usa il Technical Backlog di Stratum collegando ogni voce ad asset, rischi e decisioni.

## Errori comuni

- Costruire quello che la piattaforma trova interessante invece di quello che serve ai team.
- Backlog senza criteri di accettazione.
- Debito tecnico invisibile al management.

## Decisioni e trade-off

- Standardizzazione contro autonomia dei team: offri percorsi standard che convengano, non obblighi.
- Funzionalità nuove contro affidabilità: l'error budget aiuta a decidere.

## Checklist

- [ ] Utenti interni intervistati
- [ ] Voci del backlog complete
- [ ] Debito tecnico quantificato
- [ ] Metriche di adozione

## Deliverable

Backlog tecnico ripulito e prioritizzato con criteri di accettazione.

## Runbook e approfondimenti

I runbook adottati dalla libreria diventano voci del backlog quando servono adattamenti.

## Glossario

- Error budget (`term-error-budget`)

## Autovalutazione

1. Chi sono gli utenti di una piattaforma interna?
2. Come si rende visibile il debito tecnico?
3. Cosa contiene un buon criterio di accettazione?

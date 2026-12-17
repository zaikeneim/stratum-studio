---
id: pe-02-onboarding
kind: lesson
title: "02 · Onboarding: i primi 30-60-90 giorni"
track: track-00
order: 2
level: base
skill_level: L1
diataxis: tutorial
tech: [production-engineering]
links: [UNI-INC-001, term-blast-radius]
last_reviewed: 2026-12-17
---

## Obiettivi

- Pianificare l'ingresso in un'organizzazione esistente senza fermare chi lavora.
- Ottenere accessi in sola lettura prima di quelli di modifica.
- Arrivare al giorno 90 con una baseline AS-IS e un primo piano condiviso.

## Concetti

Un onboarding efficace si divide in tre fasi:

- **0-30 giorni, ascolto**: accessi read-only, incontri con i team, lettura di runbook, incidenti recenti e post-mortem, osservazione della reperibilità.
- **30-60 giorni, mappa**: censimento, architettura AS-IS dei servizi critici, primi rischi registrati.
- **60-90 giorni, proposta**: assessment, priorità, roadmap e prime azioni a basso rischio (quick win).

Il principio guida è *least privilege*: per capire servono permessi di lettura. I permessi di modifica arrivano dopo, insieme a runbook e affiancamento.

## Scenario

Il giorno uno ricevi un kubeconfig con privilegi cluster-admin sul cluster di produzione, «così fai prima». Nessuno ti ha ancora spiegato quali namespace siano critici.

## Esercitazione

1. Chiedi la sostituzione del kubeconfig con un ruolo in sola lettura e motiva la richiesta per iscritto.
2. Prepara un piano 30-60-90 con obiettivi e deliverable per fase.
3. Fissa un incontro con ogni team applicativo con tre domande fisse: cosa vi sveglia di notte, cosa vi rallenta, cosa temete.
4. Leggi gli ultimi cinque incidenti e annota cause e azioni rimaste aperte.

## Laboratorio

Crea in Stratum un documento di onboarding in Governance con le tre fasi. Collega i primi asset censiti e i rischi trovati nei post-mortem.

## Errori comuni

- Proporre una nuova architettura nella prima settimana.
- Accettare privilegi amministrativi «per comodità».
- Ignorare la conoscenza tacita dei colleghi senior, che non è scritta da nessuna parte.

## Decisioni e trade-off

- Velocità contro fiducia: i quick win dimostrano valore, ma devono essere davvero a basso rischio.
- Profondità contro ampiezza: meglio una mappa completa dei servizi critici che una superficiale di tutto.

## Checklist

- [ ] Accessi read-only ottenuti
- [ ] Incontri con tutti i team svolti
- [ ] Incidenti recenti letti
- [ ] Piano 30-60-90 condiviso
- [ ] Primi rischi registrati

## Deliverable

Piano 30-60-90 e documento di onboarding in Stratum, con rischi e domande aperte.

## Runbook e approfondimenti

`UNI-INC-001` descrive ruoli e flusso di un incidente: leggilo prima di entrare in reperibilità.

## Glossario

- Blast radius (`term-blast-radius`)

## Autovalutazione

1. Perché chiedere permessi di sola lettura anche se ne offrono di più ampi?
2. Cosa deve esserci al giorno 90?
3. Come si raccoglie la conoscenza tacita?

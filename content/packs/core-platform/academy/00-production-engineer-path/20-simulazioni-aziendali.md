---
id: pe-20-simulazioni-aziendali
kind: lesson
title: "20 · Simulazioni aziendali"
track: track-00
order: 20
level: avanzato
skill_level: L4
diataxis: tutorial
tech: [production-engineering]
links: [UNI-INC-001, UNI-PG-002, term-failover, term-rpo-rto, term-failback, term-blast-radius]
last_reviewed: 2026-12-17
---

## Obiettivi

- Provare procedure e decisioni in condizioni realistiche e sicure.
- Misurare tempi e lacune di persone, strumenti e documentazione.
- Trasformare i risultati in azioni concrete.

## Concetti

Tipi di simulazione:

- **Tabletop**: discussione guidata di uno scenario, senza toccare sistemi.
- **Game day**: guasto reale in un ambiente controllato (laboratorio o staging autorizzato), con osservatori e criteri di successo.
- **DR drill**: ripristino completo di un servizio da backup in un ambiente separato, con misura di RTO e RPO.

Ogni simulazione ha obiettivi, perimetro, criteri di arresto, osservatori, comunicazione preventiva e un report con azioni. Il fault injection si fa solo in ambienti autorizzati.

## Scenario

La direzione chiede se l'azienda sopravvivrebbe alla perdita dell'account AWS principale. Nessuno l'ha mai provato.

## Esercitazione

1. Prepara un tabletop sulla perdita dell'account: chi decide, cosa si ripristina, in che ordine.
2. Esegui un DR drill del database ordini nel Backup Validation Lab.
3. Esegui nel Validation Lab un game day *Indisponibilità di una dipendenza* su AS-IS e TO-BE.
4. Scrivi il report con lacune e azioni.

## Laboratorio

Backup Validation Lab, Architecture Validation Lab ed Engineering Lab: tre livelli di simulazione locali, con report che distinguono risultati misurati e limiti del test.

## Errori comuni

- Simulazioni senza criteri di successo.
- Fault injection in produzione senza autorizzazione.
- Report che non producono azioni.

## Decisioni e trade-off

- Simulazioni realistiche danno più informazioni ma costano e richiedono autorizzazioni.
- Ripetere spesso piccoli esercizi vale più di un grande esercizio annuale.

## Checklist

- [ ] Obiettivi e perimetro
- [ ] Criteri di arresto
- [ ] Ambiente autorizzato
- [ ] Misure registrate
- [ ] Azioni con owner

## Deliverable

Report della simulazione con tempi misurati, lacune e azioni.

## Runbook e approfondimenti

`UNI-INC-001` per la gestione durante l'esercizio, `UNI-PG-002` per il ripristino del database.

## Glossario

- Failover (`term-failover`)
- Failback (`term-failback`)
- RPO e RTO (`term-rpo-rto`)
- Blast radius (`term-blast-radius`)

## Autovalutazione

1. Che differenza c'è fra tabletop e game day?
2. Perché servono criteri di arresto?
3. Cosa deve contenere il report di una simulazione?

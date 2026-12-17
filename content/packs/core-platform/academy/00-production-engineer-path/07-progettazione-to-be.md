---
id: pe-07-progettazione-to-be
kind: lesson
title: "07 · Progettare il TO-BE e confrontare alternative"
track: track-00
order: 7
level: avanzato
skill_level: L4
diataxis: tutorial
prerequisites: [pe-06-progettazione-as-is]
tech: [production-engineering]
links: [term-strangler-fig, term-blast-radius, term-failover]
last_reviewed: 2026-12-17
---

## Obiettivi

- Progettare più alternative TO-BE a partire dalla stessa baseline.
- Confrontarle su rischi, costi, complessità e reversibilità.
- Promuovere una TO-BE ad AS-IS solo dopo implementazione e verifica reali.

## Concetti

Una proposta TO-BE è un branch della baseline: si modifica, si confronta, si sperimenta. Le alternative vanno confrontate su criteri espliciti:

| Criterio | Domanda |
|---|---|
| Rischi | quali rischi introduce e quali mitiga? |
| Costo | costo di esercizio e costo del cambiamento |
| Complessità operativa | nuove competenze, nuovi strumenti, nuovi runbook |
| Reversibilità | si può tornare indietro? a che costo? |
| Evidenze | cosa è stato provato in laboratorio? |

Una TO-BE diventa AS-IS solo quando è stata implementata, verificata sull'infrastruttura reale e approvata con un ADR. Un test di laboratorio superato non basta.

## Scenario

Tre opzioni per il database ordini: PostgreSQL su Kubernetes con un operator, Amazon RDS Multi-AZ, oppure mantenere la VM attuale aggiungendo uno standby.

## Esercitazione

1. Crea tre alternative TO-BE dalla baseline del modulo 6.
2. Per ognuna leggi i rischi introdotti e mitigati nel confronto con la baseline.
3. Compila una tabella con i cinque criteri.
4. Indica quale alternativa proporresti e cosa manca per decidere.

## Laboratorio

Usa *Crea alternativa TO-BE* e la scheda *Confronto con la baseline*. Nel Validation Lab esegui lo scenario *Perdita di un'istanza* sull'AS-IS e sulla TO-BE.

## Errori comuni

- Progettare una sola alternativa e chiamarla analisi.
- Assumere che il cloud gestito sia sempre la soluzione migliore.
- Promuovere a nuova baseline una TO-BE non ancora in produzione.

## Decisioni e trade-off

- Servizio gestito: meno operazioni, meno controllo, costo e lock-in maggiori.
- Big bang contro migrazione incrementale: il primo è più rapido sulla carta, la seconda più sicura.

## Checklist

- [ ] Almeno due alternative
- [ ] Confronto con la baseline letto
- [ ] Tabella dei criteri
- [ ] Esperimenti di laboratorio pianificati
- [ ] Raccomandazione motivata

## Deliverable

Alternative TO-BE in Stratum e tabella di confronto con raccomandazione.

## Runbook e approfondimenti

I runbook di rollout e rollback (`UNI-K8S-003`, `UNI-HELM-002`) danno la misura della reversibilità di ogni alternativa.

## Glossario

- Strangler Fig pattern (`term-strangler-fig`)
- Blast radius (`term-blast-radius`)
- Failover (`term-failover`)

## Autovalutazione

1. Perché un test di laboratorio superato non basta a promuovere una TO-BE?
2. Come si valuta la reversibilità?
3. Quando una migrazione incrementale è preferibile?

---
id: pe-03-stakeholder-mapping
kind: lesson
title: "03 · Stakeholder mapping"
track: track-00
order: 3
level: base
skill_level: L1
diataxis: tutorial
tech: [production-engineering]
links: [term-sla]
last_reviewed: 2026-12-17
---

## Obiettivi

- Identificare chi influenza o subisce le decisioni sulla produzione.
- Classificare gli stakeholder per interesse e potere.
- Definire un piano di comunicazione per ciascun gruppo.

## Concetti

Una mappa degli stakeholder risponde a: chi decide, chi paga, chi subisce un disservizio, chi deve approvare un cambiamento, chi possiede le informazioni.

| Quadrante | Esempi | Strategia |
|---|---|---|
| Alto potere, alto interesse | CTO, responsabile del prodotto principale | coinvolgere nelle decisioni |
| Alto potere, basso interesse | CFO, ufficio legale | informare sui rischi e sui costi |
| Basso potere, alto interesse | sviluppatori, supporto clienti | consultare spesso |
| Basso potere, basso interesse | altri reparti | aggiornare periodicamente |

Per ogni stakeholder annota cosa gli importa (costi, tempi, rischio, conformità) e in che linguaggio parlargli.

## Scenario

La migrazione su EKS è sponsorizzata dal CTO, ma il supporto clienti teme disservizi durante il cutover e il CFO ha appena tagliato il budget cloud del 20%.

## Esercitazione

1. Elenca almeno dieci stakeholder della produzione.
2. Posizionali nella matrice potere/interesse.
3. Per i quattro più rilevanti scrivi interesse principale, rischio percepito e canale di comunicazione.
4. Prepara un messaggio di tre righe sulla migrazione per CTO, CFO e supporto clienti.

## Laboratorio

Usa la RACI matrix di Stratum per collegare stakeholder e attività della migrazione; registra come rischio ogni stakeholder ad alto potere non ancora coinvolto.

## Errori comuni

- Parlare a tutti con lo stesso linguaggio tecnico.
- Scoprire uno stakeholder con potere di veto a progetto avviato.
- Confondere chi urla di più con chi decide.

## Decisioni e trade-off

- Coinvolgere molti stakeholder dà consenso ma rallenta: separa chi decide da chi viene consultato.
- La trasparenza sui rischi può spaventare: accompagnala sempre con mitigazioni e costi.

## Checklist

- [ ] Mappa completa
- [ ] Interessi annotati
- [ ] Piano di comunicazione
- [ ] Veto e approvazioni identificati

## Deliverable

Mappa degli stakeholder e piano di comunicazione per il progetto principale.

## Runbook e approfondimenti

Durante un incidente la comunicazione verso gli stakeholder segue `UNI-INC-001` (ruolo del communication lead).

## Glossario

- SLA (Service Level Agreement) (`term-sla`)

## Autovalutazione

1. Perché il supporto clienti è uno stakeholder della produzione?
2. Come presenteresti un rischio tecnico al CFO?
3. Chi ha potere di veto su un cutover?

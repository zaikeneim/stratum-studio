---
id: pe-01-mandato-responsabilita
kind: lesson
title: "01 · Mandato e responsabilità del Production Engineer"
track: track-00
order: 1
level: base
skill_level: L1
diataxis: tutorial
tech: [production-engineering]
links: [term-slo, term-error-budget, term-readiness-review]
last_reviewed: 2026-12-17
---

## Obiettivi

- Scrivere un mandato che dica di cosa il ruolo risponde e di cosa no.
- Distinguere responsabilità operative, di progettazione e di governance.
- Concordare con il management come si misura il lavoro svolto.

## Concetti

Il Production Engineer risponde della **capacità della produzione di funzionare in modo prevedibile**: disponibilità, recuperabilità, osservabilità, sicurezza operativa, costo del cambiamento. Non è il reperibile di tutto né il proprietario di ogni applicazione.

Un mandato utile contiene:

| Voce | Esempio |
|---|---|
| Perimetro | cluster Kubernetes condivisi, database PostgreSQL e MongoDB, pipeline di rilascio |
| Fuori perimetro | codice applicativo, rete aziendale, help desk |
| Diritti decisionali | blocco di un rilascio senza rollback provato; approvazione delle modifiche a backup e DR |
| Doveri | runbook aggiornati, restore test trimestrali, review di readiness |
| Misure | SLO dei servizi critici, RTO misurati, tempo medio di ripristino, debito operativo |

Senza diritti decisionali espliciti il ruolo diventa consulenza ignorabile; senza limiti diventa un collo di bottiglia.

## Scenario

Arrivi in un'azienda con tre team applicativi, due cluster Kubernetes on-premise e un progetto di migrazione su EKS già avviato. Ognuno ti chiede qualcosa di diverso: i team vogliono rilasci più veloci, il CTO vuole sapere se un disastro è sopravvivibile, la sicurezza vuole meno accessi amministrativi.

## Esercitazione

1. Elenca le richieste ricevute nella prima settimana e classificale in operative, progettuali e di governance.
2. Scrivi una bozza di mandato di una pagina con le voci della tabella.
3. Individua tre decisioni che oggi nessuno prende esplicitamente (per esempio chi approva un cambio di retention dei backup).
4. Discuti la bozza con il tuo responsabile e registra le modifiche.

## Laboratorio

In Stratum crea un documento RACI in Governance con le attività del mandato (rilascio, backup, restore test, risposta agli incidenti) e assegna Responsible, Accountable, Consulted e Informed. Il RACI diventa il riferimento per i moduli successivi.

## Errori comuni

- Accettare un mandato implicito («occupati della produzione»), che rende impossibile dire di no.
- Misurare il ruolo sul numero di ticket chiusi invece che su affidabilità e recuperabilità.
- Prendere in carico la reperibilità di servizi senza runbook né SLO.

## Decisioni e trade-off

- Perimetro largo dà visibilità ma diluisce l'impatto: meglio partire dai servizi critici.
- Diritti di veto rafforzano la sicurezza operativa ma rallentano i team: limitali a criteri oggettivi (rollback, backup, osservabilità).

## Checklist

- [ ] Perimetro e fuori perimetro scritti
- [ ] Diritti decisionali concordati
- [ ] Misure di successo definite
- [ ] RACI delle attività principali creato
- [ ] Mandato approvato dal responsabile

## Deliverable

Mandato del ruolo (una pagina) e matrice RACI in Stratum.

## Runbook e approfondimenti

Per il lavoro quotidiano parti dalla Runbook Library: `UNI-INC-001` per la gestione degli incidenti, `UNI-INC-002` per i post-mortem.

## Glossario

- SLO (Service Level Objective) (`term-slo`)
- Error budget (`term-error-budget`)
- Production Readiness Review (PRR) (`term-readiness-review`)

## Autovalutazione

1. Quali decisioni dovrebbe poter bloccare il ruolo, e con quale criterio?
2. Perché il numero di ticket chiusi è una cattiva misura?
3. Che differenza c'è fra essere Responsible e Accountable per il restore test?

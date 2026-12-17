---
id: pe-04-censimento
kind: lesson
title: "04 · Censimento dell'infrastruttura"
track: track-00
order: 4
level: intermedio
skill_level: L2
diataxis: tutorial
tech: [production-engineering]
links: [term-drift, term-infrastructure-as-code]
last_reviewed: 2026-12-17
---

## Obiettivi

- Costruire un inventario affidabile di asset, ambienti e responsabili.
- Distinguere informazioni osservate, dichiarate e da verificare.
- Usare connettori in sola lettura senza importare segreti.

## Concetti

Il censimento raccoglie, per ogni asset: tipo, tecnologia e versione, ambiente, owner tecnico e applicativo, criticità, dipendenze, backup e RPO/RTO, ultima verifica, fonte dell'informazione.

Le fonti hanno affidabilità diversa:

- **Osservato**: letto dal sistema reale (API Kubernetes, AWS, database) in sola lettura.
- **Dichiarato**: riferito da una persona o da un documento.
- **Da verificare**: dedotto o incompleto.

Un inventario che non dice da dove viene ogni dato non è verificabile. Le dipendenze vanno registrate solo se dimostrate (configurazione, traffico, codice), mai per somiglianza di nomi.

## Scenario

Il foglio di calcolo ufficiale elenca 40 server, il cluster Kubernetes ne mostra 25 come nodi, la fattura AWS contiene 60 istanze EC2. Nessuna delle tre fonti è aggiornata.

## Esercitazione

1. Importa il foglio di calcolo in Stratum (Inventario, import CSV).
2. Configura un connettore Kubernetes in sola lettura e confronta i risultati con l'inventario.
3. Marca come *da verificare* ogni asset presente in una sola fonte.
4. Per i 10 asset più critici individua owner e dipendenze reali.

## Laboratorio

Discovery in Stratum: connettore Kubernetes o AWS in sola lettura, poi riconciliazione con gli asset esistenti. Controlla che nessun valore di Secret sia stato importato.

## Errori comuni

- Usare credenziali amministrative per il discovery.
- Importare valori dei Secret insieme ai metadati.
- Considerare completo un inventario senza owner.

## Decisioni e trade-off

- Discovery automatico è aggiornato ma non conosce criticità e owner: servono entrambi.
- Censire tutto subito è costoso: parti dai servizi critici e allarga.

## Checklist

- [ ] Fonti elencate
- [ ] Asset critici con owner
- [ ] Dipendenze dimostrate
- [ ] Stato di evidenza indicato
- [ ] Nessun segreto nell'inventario

## Deliverable

Inventario in Stratum con fonte, evidenza e owner degli asset critici.

## Runbook e approfondimenti

`UNI-K8S-001` e `UNI-AWS-002` contengono i comandi di lettura utili a verificare quanto censito.

## Glossario

- Drift (`term-drift`)
- Infrastructure as Code (`term-infrastructure-as-code`)

## Autovalutazione

1. Perché la fonte di un dato è importante quanto il dato?
2. Quando una dipendenza può essere registrata?
3. Che permessi servono a un connettore di discovery?

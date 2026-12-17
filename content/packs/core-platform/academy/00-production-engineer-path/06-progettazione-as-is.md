---
id: pe-06-progettazione-as-is
kind: lesson
title: "06 · Progettare l'AS-IS"
track: track-00
order: 6
level: intermedio
skill_level: L2
diataxis: tutorial
prerequisites: [pe-04-censimento]
tech: [production-engineering]
links: [term-drift, term-blast-radius]
last_reviewed: 2026-12-17
---

## Obiettivi

- Descrivere l'architettura attuale com'è, non come dovrebbe essere.
- Usare i livelli C4 per controllare il dettaglio.
- Congelare una baseline immutabile da confrontare con le proposte.

## Concetti

L'AS-IS è la fotografia verificata dello stato attuale. Si costruisce dall'inventario e dalle osservazioni, non dai diagrammi ufficiali, che spesso descrivono un'intenzione.

Regole:

- un diagramma per livello di dettaglio (contesto, container, componente), non uno solo con tutto;
- relazioni tipizzate (HTTP, database, messaging, replica, backup, monitoraggio) con protocollo, porta e cifratura;
- fatti di progetto (repliche, esposizione, limiti) dichiarati con la loro fonte;
- ciò che non si conosce resta segnato come sconosciuto.

Quando l'AS-IS è condiviso, si congela uno **snapshot**: le proposte TO-BE si confrontano con quello.

## Scenario

Il diagramma in wiki mostra un PostgreSQL in alta disponibilità con standby; in realtà lo standby è spento da sei mesi per risparmiare.

## Esercitazione

1. Ridisegna in Architecture Studio la vista container dei servizi critici dal censimento.
2. Tipizza ogni relazione e indica protocollo e cifratura.
3. Segna come *da verificare* ogni fatto dichiarato ma non osservato.
4. Congela uno snapshot AS-IS.

## Laboratorio

In Architecture Studio: *Congela snapshot*. Esporta il diagramma in SVG per il documento di assessment.

## Errori comuni

- Copiare il diagramma ufficiale senza verificarlo.
- Mettere tutti i livelli di dettaglio in un'unica vista.
- Modificare l'AS-IS per farlo assomigliare alla soluzione desiderata.

## Decisioni e trade-off

- Dettaglio contro leggibilità: il livello container basta per la maggior parte delle decisioni.
- Precisione contro tempo: modella con cura i servizi critici, il resto a livello di contesto.

## Checklist

- [ ] Vista per livello C4
- [ ] Relazioni tipizzate
- [ ] Fatti con fonte
- [ ] Sconosciuti segnati
- [ ] Snapshot congelato

## Deliverable

Baseline AS-IS congelata e diagrammi esportati.

## Runbook e approfondimenti

Il blast radius della baseline guida la scelta dei runbook da preparare per primi.

## Glossario

- Drift (`term-drift`)
- Blast radius (`term-blast-radius`)

## Autovalutazione

1. Perché l'AS-IS non si copia dalla documentazione esistente?
2. A cosa serve congelare uno snapshot?
3. Come si rappresenta un'informazione sconosciuta?

---
id: "UNI-INC-001"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Gestione di un incidente di produzione"
domain: "incident/response"
category: "checklist"
risk: "read-only"
environments: ["prod", "staging"]
versions: ["Indipendente dalla tecnologia"]
tech: []
tags: ["incident", "comunicazione", "ruoli"]
permissions: ["Accesso ai canali di comunicazione dell'incidente e al monitoraggio"]
prerequisites: ["Matrice di escalation e reperibilità aggiornate"]
rollback: "Non applicabile: procedura organizzativa. Le azioni tecniche seguono i runbook specifici con il loro rollback."
sources: [{"title": "Google SRE Book — Managing Incidents", "url": "https://sre.google/sre-book/managing-incidents/"}, {"title": "Google SRE Workbook — Incident Response", "url": "https://sre.google/workbook/incident-response/"}]
---

## Scopo

Coordinare la risposta a un incidente: ruoli chiari, comunicazione regolare, mitigazione prima della causa radice.

## Quando usarla

Degrado o indisponibilità con impatto sugli utenti, o rischio concreto di impatto.

## Checklist preliminare

- [ ] Incidente dichiarato con severità iniziale.
- [ ] Canale dedicato aperto.
- [ ] Incident commander nominato.

## Procedura

1. **Dichiarare** l'incidente: severità, sintomo osservato, ora di inizio.
2. **Assegnare i ruoli**: incident commander (coordina, non esegue), operations lead (esegue le azioni tecniche), communications lead (aggiorna stakeholder), scribe (registra cronologia e decisioni).
3. **Stabilizzare prima di capire**: rollback dell'ultima modifica, failover, riduzione del carico. Una mitigazione nota vale più di una diagnosi completa.
4. **Comunicare** a intervalli fissi (es. ogni 30 minuti): stato, impatto, prossima azione, prossimo aggiornamento.
5. **Registrare** ogni azione con orario e autore nella cronologia.
6. **Chiudere** quando l'impatto è risolto e il monitoraggio lo conferma; aprire il post-mortem (UNI-INC-002).

## Output atteso e interpretazione

- Cronologia completa con orari di rilevamento, mitigazione e risoluzione.
- Ogni azione tecnica rimandata a un runbook o documentata.

## Errori frequenti

- L'incident commander che si mette a fare debugging.
- Più persone che cambiano la produzione senza coordinarsi.
- Silenzio verso gli stakeholder finché non si conosce la causa.

## Verifiche finali e criteri di successo

- [ ] Impatto rientrato, confermato dal monitoraggio.
- [ ] Stakeholder informati della chiusura.
- [ ] Post-mortem pianificato con owner e data.

## Rollback

Non applicabile.

## Escalation

Alzare la severità e coinvolgere il livello successivo della matrice di escalation se la mitigazione non arriva entro i tempi della severità.

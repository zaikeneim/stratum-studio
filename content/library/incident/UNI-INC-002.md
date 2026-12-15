---
id: "UNI-INC-002"
kind: "procedure"
runbook_type: "universal"
approval: "under-review"
validation: "draft"
version: "0.1.0"
last_reviewed: "2026-12-15"
title: "Post-mortem blameless"
domain: "incident/postmortem"
category: "checklist"
risk: "read-only"
environments: ["prod", "staging"]
versions: ["Indipendente dalla tecnologia"]
tech: []
tags: ["postmortem", "rca", "azioni"]
permissions: ["Accesso a cronologia, log e metriche dell'incidente"]
prerequisites: ["Incidente chiuso", "Cronologia raccolta durante la gestione"]
rollback: "Non applicabile: procedura documentale."
sources: [{"title": "Google SRE Book — Postmortem Culture", "url": "https://sre.google/sre-book/postmortem-culture/"}, {"title": "Google SRE Workbook — Postmortem Culture", "url": "https://sre.google/workbook/postmortem-culture/"}]
---

## Scopo

Imparare da un incidente e ridurre la probabilità o l'impatto della sua ripetizione, senza cercare colpevoli.

## Quando usarla

Dopo ogni incidente di severità definita dalla policy, o quando un quasi-incidente rivela un rischio rilevante.

## Checklist preliminare

- [ ] Cronologia, grafici e log disponibili.
- [ ] Partecipanti alla gestione invitati alla revisione.

## Procedura

1. **Riepilogo**: cosa è successo, impatto (utenti, durata, dati), severità.
2. **Cronologia**: eventi con orario, da rilevamento a risoluzione.
3. **Cause**: catena di fattori che hanno reso possibile l'incidente e ritardato la risposta; evitare una sola causa radice.
4. **Cosa ha funzionato** e **cosa no** nella risposta.
5. **Azioni**: ciascuna con owner, data e tipo (prevenzione, rilevamento, mitigazione). Registrarle nel backlog tecnico.
6. **Revisione** con il team e pubblicazione.

## Output atteso e interpretazione

- Documento che un collega assente può leggere e capire.
- Azioni tracciate nel backlog con owner e scadenza.

## Errori frequenti

- Fermarsi a «errore umano»: è il punto di partenza dell'analisi, non la conclusione.
- Azioni generiche senza owner («migliorare il monitoraggio»).
- Post-mortem scritto e mai revisionato.

## Verifiche finali e criteri di successo

- [ ] Post-mortem revisionato e pubblicato.
- [ ] Ogni azione ha owner e data.
- [ ] Rischi nuovi registrati nel registro rischi.

## Rollback

Non applicabile.

## Escalation

Management tecnico se le azioni richiedono priorità o budget fuori dal team.

# Verifica v1.2

Data: 2026-12-15. Windows 11, Docker Desktop in esecuzione.

| Controllo | Esito |
|---|---|
| `cargo test --lib` | 95 superati, 4 ignorati |
| `cargo clippy --lib --tests -D warnings` | pulito |
| `npm test` (Vitest) | 55 superati |
| `tsc --noEmit` | ok |
| `npm run test:desktop` (app reale, IPC reale, tutte le spec) | 35 superati |

La run desktop completa è stata eseguita prima dell'aumento di versione a 1.2.0. Dopo la run sono cambiati solo i numeri di versione e la documentazione; test Rust, clippy, tsc e Vitest sono stati rieseguiti dopo l'aumento.

## Cosa copre

- Palette: 99 componenti validi; proprietà di tipo errato, fuori limite, non previste o con caratteri di controllo rifiutate (unit test e salvataggio reale).
- Relazioni tipizzate: tipo, porta, criticità e lunghezza dei testi validati; collegamento non cifrato segnalato con la severità del contesto.
- Blast radius: dipendenti transitivi con distanza; monitoraggio e backup non propagano (Vitest e canvas nell'app).
- Snapshot: creati solo dall'azione dedicata, rifiutati in modifica e in creazione manuale (unit test e IPC reale).
- Promozione: rifiutata senza date di implementazione e verifica e senza ADR accettato (un ADR proposto non basta); quando consentita congela l'AS-IS, sposta le alternative sorelle sullo snapshot, lascia quelle su snapshot precedenti, rende la proposta non modificabile. Verificata sui file prodotti dall'app.
- Confronto: rischi introdotti e mitigati; overlay sul canvas.
- Undo/redo nell'editor, minimappa visibile.
- Export SVG e PNG: deterministico (unit test), file reali dall'app, estensione verificata.
- Da un elemento senza asset, Command Studio si apre con le tecnologie del componente.

## Non verificato o limiti noti

- L'immutabilità di snapshot e proposte promosse vale per le operazioni di Stratum: un file modificato a mano fuori dall'app non viene bloccato (lo mostra Git).
- I collegamenti sul canvas escono sempre dal lato destro e entrano dal sinistro: con l'origine a destra della destinazione la freccia gira intorno ai nodi. *Layout automatico* li riordina. L'export SVG/PNG sceglie invece il lato più vicino.
- Il PNG usa i font inclusi (DejaVu Sans Mono): l'aspetto differisce dal canvas, non il contenuto.
- Non implementati in questa release: livelli L0–L5 e drill-down, selezione multipla, raggruppamento, template, modalità presentazione.
- Build release e installer non rifatti per la v1.2.

---
id: mongo-modeling-indexes
kind: lesson
title: "Modellazione dei documenti e indici: explain, ESR e query lente"
track: track-mongodb
order: 2
level: intermedio
skill_level: L2
diataxis: how-to
tech: [mongodb]
tags: [data-modeling, index, compound-index, explain, performance, query]
prerequisites: [mongo-replica-set-concerns]
links: [term-mongo-index, term-mongo-explain-plan]
objectives:
  - "Scegliere fra incorporare e referenziare i dati in base alle letture"
  - "Progettare un indice composto con la regola Equality, Sort, Range"
  - "Leggere un piano di esecuzione e riconoscere una scansione completa"
compatible_versions:
  - "MongoDB 6.0, 7.0 e 8.0 (mongosh)"
quiz:
  - question: "Una query filtra per status uguale a un valore, ordina per createdAt e filtra un intervallo di totale. Quale indice composto segue la regola ESR?"
    options:
      - "{ total: 1, createdAt: -1, status: 1 }"
      - "{ status: 1, createdAt: -1, total: 1 }"
      - "{ createdAt: -1, total: 1, status: 1 }"
      - "Tre indici separati su ciascun campo"
    answer: 1
    explanation: "Equality, Sort, Range: prima i campi confrontati per uguaglianza, poi quelli di ordinamento, infine gli intervalli. Così l'indice restituisce i documenti già ordinati e limita la scansione."
  - question: "In explain executionStats una query restituisce 20 documenti ma totalDocsExamined vale 1.200.000 con stage COLLSCAN. Cosa indica?"
    options:
      - "Che la query è ottimale"
      - "Che non è stato usato un indice e la collection è stata letta per intero"
      - "Che il replica set è in ritardo"
      - "Che i documenti superano 16 MB"
    answer: 1
    explanation: "COLLSCAN è una scansione completa. Un rapporto fra documenti esaminati e restituiti vicino a 1 indica un indice adatto; qui serve un indice che copra il filtro."
sources:
  - title: "MongoDB docs — Data Modeling"
    url: https://www.mongodb.com/docs/manual/data-modeling/
  - title: "MongoDB docs — Indexes"
    url: https://www.mongodb.com/docs/manual/indexes/
  - title: "MongoDB docs — The ESR (Equality, Sort, Range) Guideline"
    url: https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/
  - title: "MongoDB docs — Explain Results"
    url: https://www.mongodb.com/docs/manual/reference/explain-results/
  - title: "MongoDB docs — Database Profiler"
    url: https://www.mongodb.com/docs/manual/tutorial/manage-the-database-profiler/
last_reviewed: 2026-12-17
---

## Concetti

- **Documento**: l'unità di dati, fino a 16 MB. I dati letti insieme si possono **incorporare** nello stesso documento; quelli che crescono senza limite o sono condivisi si **referenziano** con un identificativo.
- **Indice**: struttura ordinata (B-tree) su uno o più campi che evita di leggere tutta la collection. Ogni indice rallenta le scritture e occupa memoria.
- **Indice composto**: su più campi, in un ordine che conta. La guida **ESR** (Equality, Sort, Range) indica l'ordine efficace.
- **Piano di esecuzione**: come il motore esegue la query, letto con `explain()`.

## Come funziona

Il query planner sceglie fra gli indici candidati e mette in cache il piano migliore per la forma della query. Con `explain("executionStats")` si confrontano tre valori: documenti restituiti (`nReturned`), chiavi esaminate (`totalKeysExamined`) e documenti esaminati (`totalDocsExamined`). Lo stage `IXSCAN` indica l'uso di un indice, `COLLSCAN` una scansione completa, `SORT` un ordinamento in memoria (limitato e costoso).

La modellazione parte dalle letture: un ordine con le sue righe si legge sempre insieme e le righe sono limitate, quindi si incorporano; gli eventi di tracking di un ordine crescono senza limite e si mettono in una collection separata. Un array che cresce senza limite in un documento rende il documento sempre più grande, fino al limite di 16 MB.

Le query lente si trovano nel log (`slowms`, default 100 ms) o con il profiler, che però va attivato con attenzione perché ha un costo.

## Diagramma

```
query: { status: "paid", total: { $gte: 100 } }  sort: { createdAt: -1 }

indice { status: 1, createdAt: -1, total: 1 }
         E            S              R
IXSCAN -> documenti già ordinati -> niente SORT in memoria
nReturned 20 · totalKeysExamined 31 · totalDocsExamined 20
```

## Esempio

```
db.orders.createIndex(
  { status: 1, createdAt: -1, total: 1 },
  { name: "status_createdAt_total" }
)
db.orders.find({ status: "paid", total: { $gte: 100 } })
  .sort({ createdAt: -1 }).limit(20)
  .explain("executionStats")
```

La creazione di un indice su una collection grande consuma risorse: in produzione si pianifica, si verifica lo spazio e si segue l'avanzamento con `db.currentOp()`.

## Comandi

```
db.orders.getIndexes()
db.orders.aggregate([{ $indexStats: {} }])
db.orders.find({ status: "paid" }).explain("executionStats")
db.orders.stats()
db.getProfilingStatus()
```

`$indexStats` mostra quante volte ogni indice è stato usato dall'ultimo riavvio: un indice mai usato costa senza servire. La sua rimozione è una modifica da approvare, perché una query rara potrebbe dipenderne.

## Errori comuni

- Un indice per ogni campo invece di indici composti pensati per le query reali.
- Ordine dei campi dell'indice composto non coerente con filtro e ordinamento.
- Array incorporati che crescono senza limite.
- Espressioni regolari non ancorate o `$where` su collection grandi.
- Profiler a livello 2 lasciato attivo in produzione.

## Caso realistico

La pagina "ultimi ordini pagati" impiega 4 secondi nelle ore di punta. Il log mostra la query con `COLLSCAN` e `totalDocsExamined` di oltre un milione per 20 risultati: esisteva un indice su `createdAt` ma non su `status`. Con l'indice ESR dell'esempio la query scende sotto i 10 ms e `totalDocsExamined` è uguale a `nReturned`. L'indice su `createdAt`, rimasto inutilizzato secondo `$indexStats` per un mese, viene rimosso dopo una revisione.

## Esercitazione

1. Carica in laboratorio una collection con almeno 500.000 documenti di prova.
2. Esegui la query dell'esempio senza indice e annota i valori di `explain`.
3. Crea un indice con i campi nell'ordine sbagliato (range prima di sort) e poi quello ESR; confronta chiavi esaminate e presenza dello stage `SORT`.

## Criteri di successo

- Con l'indice ESR la query non ha stage `SORT` e `totalDocsExamined` è vicino a `nReturned`.
- Sai motivare per un caso reale la scelta fra incorporare e referenziare.

## Autovalutazione

1. Perché ogni indice in più ha un costo anche se non viene usato?
2. Cosa indica uno stage `SORT` nel piano di esecuzione?
3. Quando un array incorporato è una cattiva scelta?

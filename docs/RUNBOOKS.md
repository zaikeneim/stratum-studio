# Scrivere runbook

## Nel workspace

Runbook Studio → **+ Nuova**, oppure **Copia nel workspace** da un runbook della libreria. Il file è `runbook/RUN-<DOMINIO>-<NNN>.md`: frontmatter YAML e corpo Markdown. Ogni salvataggio aumenta la versione e aggiunge una voce alla cronologia.

Tipologie: *di progetto* (predefinita), *di componente* (indicare almeno un asset), *di incidente*. Stati di approvazione: bozza → in revisione → approvato (con revisore) → validato (con data dell'ultimo test); poi obsoleto o archiviato.

Mai credenziali nei comandi: password tramite `~/.pgpass`, prompt dello strumento o variabili d'ambiente dell'operatore; profili AWS con credenziali temporanee.

## Nella libreria universale

File `content/library/<dominio>/UNI-<DOMINIO>-<NNN>.md`, validato da `cargo test --lib runbook`. Campi obbligatori: `runbook_type: universal`, `version`, `versions`, `permissions`, `last_reviewed`, `approval`, `validation`, `rollback`, `sources` con URL https alla documentazione ufficiale. Sezioni obbligatorie, con questi titoli esatti:

```
## Scopo
## Quando usarla
## Checklist preliminare
## Procedura
## Output atteso e interpretazione
## Errori frequenti
## Verifiche finali e criteri di successo
## Rollback
## Escalation
```

Scrivere procedure originali e sintetiche, non copie dei manuali. `validation` resta `draft` finché la procedura non è stata eseguita in laboratorio (`lab-tested`) o confrontata riga per riga con la documentazione della versione indicata (`doc-verified`).

## Alberi decisionali

```yaml
decision_tree:
  title: HTTP 503
  start: pods
  nodes:
    - id: pods
      question: I Pod sono pronti?
      command: k8s-workload-status      # id del catalogo di Command Studio
      answers:
        - {label: "No", next: probe}
        - {label: "Sì", outcome: "Controllare targetPort del Service."}
    - id: probe
      question: La readiness probe fallisce?
      answers:
        - {label: "Sì", outcome: "Correggere la probe."}
        - {label: "No", outcome: "Vedere i log del container."}
```

Ogni risposta ha `next` (un altro passo) oppure `outcome` (esito finale). Niente cicli; tutti i passi raggiungibili da `start`. Mettere tra virgolette `"Sì"`, `"No"` e i testi con `: `.

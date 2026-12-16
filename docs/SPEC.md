# Stratum Studio — Specifica

Engineering & Product Operations. Workstation personale, local-first, per Technical Product Owner e Production Engineer.

Stato: bozza 0.6 · 2026-12-14

## 1. Scopo

Uno strumento per **comprendere, censire, progettare, decidere, documentare e verificare** un'infrastruttura di produzione. Non è una GUI per Kubernetes e non sostituisce Rancher, Backstage o SonarQube: legge da quei sistemi, non li comanda.

Ciclo che tiene insieme le aree:

```
studio (Academy) -> progetto (Architecture) -> verifica (Lab) -> patrimonio (Runbook, ADR)
            ^                                                          |
            +---------------- criticità dal censimento (Inventory) <---+
```

Una criticità del censimento deve poter diventare proposta architetturale, item di backlog, esercitazione e procedura di runbook. Per questo tutte le aree condividono un unico modello dati (§4).

## 2. Principi vincolanti

1. **Local-first.** L'app funziona offline. Nessuna dipendenza da server.
2. **File come fonte di verità.** Il workspace è una cartella di file Markdown/YAML versionabile con Git. SQLite è un indice ricostruibile, mai l'unica copia di un dato.
3. **Sola lettura verso l'esterno.** Nessuna modalità di modifica della produzione. I connettori (v0.8, v0.9) leggono.
4. **Evidenza esplicita.** Ogni dato porta la sua provenienza: dichiarato a mano, rilevato da connettore, da verificare. Ogni contenuto formativo porta fonti, versione tecnologica, data di ultima verifica.
5. **Regole contestuali, non dogmi.** Le regole di review tengono conto di ambiente e criticità.
6. **Niente segreti nel workspace.** Credenziali nel portachiavi OS. State e plan Terraform mai copiati nel workspace.
7. **Nessun dato infrastrutturale verso AI esterne** senza azione esplicita dell'utente.
8. **Ogni release consegna funzionalità usabili.** Niente pulsanti senza comportamento: le aree non ancora implementate appaiono come roadmap, non come schermate vuote.

## 3. Aree funzionali

| Area | Scopo | Release |
|---|---|---|
| Academy | Percorsi formativi 01–12, lezioni, glossario, autovalutazione | v0.1 (lettura), poi esercizi |
| Runbook Studio | Procedure operative con ciclo di vita, export PDF A5/booklet/A4, MD, HTML, DOCX, JSON/YAML | v0.1 (lettura + import), v0.2 (editor, export) |
| Asset Inventory | Censimento asset, ownership, dipendenze, evidenze, registro rischi | v0.3 |
| Architecture Studio | Canvas C4, AS-IS/TO-BE, diff, ADR, review engine a regole | v0.4 |
| Infrastructure Studio | Editor Kubernetes, Helm, Terraform, EKS, Rancher, pipeline, secret | v0.5 |
| Product Governance | Roadmap, backlog, debito tecnico, RACI, prioritizzazione (RICE, WSJF, pesata), onboarding 90 giorni, report | v0.6 |
| Engineering Lab | Laboratori su kind (poi Docker Compose / K3d), incidenti simulati, validazione runbook | v0.7: kind, HTTP 503, OOMKilled |
| Quality & Reliability | SonarQube, SLO, correlazione qualità/incidenti/criticità | v0.8: Quality Gate e metriche SonarQube, rilievi live, rischi per asset; SLO e incidenti dopo |
| Live Discovery | Connettori read-only (K8s, AWS, Rancher, SonarQube, DB, RabbitMQ) | v0.8: Kubernetes e SonarQube; v0.9: PostgreSQL, MongoDB, RabbitMQ, Rancher, AWS (EKS, RDS, VPC) |

Modalità operative (gate di sicurezza, applicate dal backend, non solo dalla UI):

| Modalità | Può | Non può |
|---|---|---|
| Study | leggere contenuti, simulazioni | rete verso sistemi aziendali |
| Design | generare configurazioni, analisi statica | eseguire comandi |
| Discovery | connessioni read-only ad ambienti autorizzati | scrivere su sistemi remoti |
| Lab | eseguire comandi su ambienti locali isolati | toccare contesti non-lab |

v0.1 implementa solo Study. v0.5 aggiunge Design (analisi statica). v0.7 aggiunge Lab (§4.8). v0.8 aggiunge Discovery (§4.9).

## 4. Modello dati comune

### 4.1 Workspace

Cartella con questa struttura:

```
<workspace>/
  stratum.yaml              # manifest: nome, tipo, schema_version
  academy/
    <NN-slug>/
      _track.md             # descrittore del percorso
      <lesson-slug>.md      # lezioni
  glossary/<term-slug>.md
  runbook/<ID>.md           # una procedura per file
  inventory/<id>.md         # un asset per file (v0.3)
  risks/<RISK-NNN>.md       # un rischio per file (v0.3)
  infrastructure/           # file Kubernetes, Helm, Terraform, Fleet così come sono (v0.5)
  backlog/<BL-NNN>.md       # item di backlog (v0.6)
  raci/<RACI-NNN>.md        # matrici di responsabilità (v0.6)
  onboarding/<ONB-NNN>.md   # piani dei primi 90 giorni (v0.6)
  reports/                  # report salvati: Markdown semplice, non indicizzato (v0.6)
  audit/<modo>-YYYY-MM.jsonl # audit di Lab (v0.7) e Discovery (v0.8), non indicizzato
  discovery/                # connessioni e ultima lettura sanitizzata per connessione (v0.8), non indicizzato
  .stratum/                 # locale, in .gitignore
    index.db                # indice SQLite + FTS5, ricostruibile
  .gitignore
```

Aree successive aggiungono cartelle (`architecture/`, `decisions/`, `labs/`) con la stessa convenzione. `infrastructure/`, `reports/`, `audit/` e `discovery/` contengono file normali e non vengono letti come documenti.

`stratum.yaml`:

```yaml
name: Personale
kind: personal          # personal | company — mai mescolati nello stesso workspace
schema_version: 1
```

### 4.2 Documento

Ogni file è un **documento**: frontmatter YAML + corpo Markdown. Campi comuni:

| Campo | Tipo | Note |
|---|---|---|
| `id` | string | unico nel workspace, stabile |
| `kind` | enum | `track`, `lesson`, `term`, `procedure`, `asset`, `risk`, `architecture`, `adr`, `backlog_item`, `raci`, `onboarding` (poi `lab`) |
| `title` | string | |
| `tags` | string[] | |
| `tech` | string[] | tecnologie (`kubernetes`, `helm`, `mongodb`…) |
| `sources` | Source[] | `{ title, url?, version?, checked_at? }` |
| `verified_at` | date? | ultima verifica umana del contenuto |
| `links` | string[] | id di altri documenti (relazioni tra aree) |

Le relazioni generiche tra aree sono `links` per id, senza controllo. Le relazioni tipizzate sono campi dedicati con kind di destinazione verificato (§4.3): `asset.depends_on → asset`, `risk.assets → asset`, `architecture.nodes[].asset_id → asset`, `architecture.baseline → architecture`, `adr.architectures → architecture`, `adr.assets → asset`, `adr.superseded_by → adr`, `backlog_item.assets → asset`, `backlog_item.risks → risk`, `backlog_item.decisions → adr`, `raci.assets → asset`.

### 4.3 Specializzazioni v0.1

**track**: `order` (1–12), `summary`.

**lesson**: `track` (id del percorso), `order`, `level` (`base` | `intermedio` | `avanzato`).

**term**: `aliases` (string[]).

**procedure** — classificazione a tre assi indipendenti, che estende la classificazione RO/RW/PROD del Pocket Runbook:

| Asse | Campo | Valori |
|---|---|---|
| Rischio del comando | `risk` | `read-only`, `write`, `destructive` |
| Ambiente ammesso | `environments` | sottoinsieme di `lab`, `dev`, `staging`, `prod` |
| Stato di validazione | `validation` | `draft`, `doc-verified`, `lab-tested`, `prod-verified` |

Altri campi: `domain` (es. `kubernetes/networking`), `category` (`triage`, `diagnosis`, `remediation`, `backup`, `dr`, `checklist`), `prerequisites` (string[]), `rollback` (string), `version` (semver del contenuto).

Esempio:

```markdown
---
id: RUN-K8S-023
kind: procedure
title: Diagnosi di un errore HTTP 503
domain: kubernetes/networking
category: triage
risk: read-only
environments: [lab, dev, staging, prod]
validation: draft
prerequisites: [Accesso RBAC in lettura al namespace]
rollback: Non richiesto, procedura solo diagnostica.
tech: [kubernetes]
sources:
  - title: Kubernetes docs — Debug Services
    url: https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/
---

## Obiettivo
...
```

### 4.3.1 Specializzazioni v0.3

**asset** — scheda di censimento. Id libero (lettere, cifre, `-`), proposto come `asset-<slug del nome>`.

| Gruppo | Campi |
|---|---|
| Identificazione | `asset_type` (`service`, `database`, `queue`, `cache`, `cluster`, `storage`, `network`, `gateway`, `pipeline`, `repository`, `cloud`, `external`, `other`), `criticality` (`low`, `medium`, `high`, `critical`) |
| Evidenza | `evidence` (`declared`, `detected`, `to-verify`), `evidence_date` (obbligatoria per `detected`) |
| Ownership | `owner_team`, `technical_contact`, `functional_contact` |
| Ciclo di vita | `lifecycle` (`planned`, `active`, `deprecated`, `retired`), `version` (versione software, testo libero), `end_of_support` |
| Infrastruttura | `environments`, `cluster`, `namespace`, `aws_account`, `region` |
| Deployment | `repository`, `pipeline`, `helm_chart` |
| Dipendenze | `depends_on` (id di asset; un asset non dipende da sé stesso) |
| Sicurezza | `exposure` (`internal`, `partner`, `public`), `auth` |
| Affidabilità | `sla`, `slo` |
| Backup | `backup_frequency`, `backup_retention`, `rpo`, `rto`, `last_restore_test` |
| Qualità | `quality_gate`, `coverage`, `sonar_project` (chiave del progetto SonarQube, v0.8), `quality_checked_at` (v0.8) |
| Origine | `source_ref` (v0.8, v0.9): identità stabile di ciò da cui l'asset è stato importato, scritta da Live Discovery: `k8s:<cluster>/<namespace>/<Kind>/<nome>`, `pg:<host>:<porta>`, `mongo:<host>`, `rabbitmq:<host>`, `rancher:<host>/<id cluster>`, `aws:<account>/<regione>/<eks\|rds\|vpc>/<nome o id>` |

Obbligatori: `asset_type`, `criticality`, `evidence`. Il corpo Markdown è la descrizione.

**risk** — registro dei rischi. Id `RISK-<NNN>`. `probability` e `impact` interi 1–5, `status` (`open`, `mitigating`, `accepted`, `closed`), `owner`, `assets` (id di asset), `mitigation` (obbligatoria per `mitigating`), `review_date`. Punteggio = probabilità × impatto; livello alto ≥ 15, medio ≥ 8, basso altrimenti.

### 4.3.2 Specializzazioni v0.4

**architecture** — vista C4 in `architecture/<id>.md`. Campi obbligatori: `scenario` (`as-is`, `to-be`), `level` (`context`, `container`, `component`), `environment` (`lab`, `dev`, `staging`, `prod`), `criticality` e liste `nodes`, `relationships`. Una proposta può indicare `baseline`: un'altra vista AS-IS dello stesso livello C4. La copia TO-BE mantiene gli id locali degli elementi, senza modificare la baseline.

Ogni nodo ha `id` locale univoco e stabile, `name`, `element_type` (`person`, `system`, `container`, `component`), `position: {x, y}`; facoltativi `technology`, `description`, `asset_id`, `facts`. Contesto ammette persone/sistemi; container aggiunge applicazioni e archivi dati; componenti aggiunge i moduli interni. Container C4 non significa container Docker. Limiti per vista: 500 nodi e 2000 relazioni. Coordinate finite entro ±100000.

Ogni relazione ha `id` locale univoco, `source`, `target`, `label` non vuota e `technology` facoltativa. Gli estremi devono esistere ed essere distinti. Rimuovere un nodo dall'editor rimuove anche le sue relazioni.

`facts` contiene fatti dichiarati di progetto: `asset_type`, `replicas` (intero 1–100000), `resource_limits` (booleano), `exposure`, `auth`, `owner_team`, `last_restore_test`, `quality_gate`. I campi omessi ereditano l'inventario collegato; quelli dichiarati lo sostituiscono nella vista, senza modificare l'asset. Dati mancanti non sono evidenze positive.

**adr** — Architecture Decision Record, decisione architetturale in `decisions/ADR-<NNN>.md`. Campi: `status` (`proposed`, `accepted`, `deprecated`, `superseded`), `date`, `decision`, `architectures` (id di viste), `assets` (id di asset), `superseded_by` (id ADR). Lo stato accettato richiede data e decisione; lo stato sostituito richiede un altro ADR. Il corpo Markdown documenta contesto, alternative, conseguenze e verifica. Id stabile, revisione e campi sconosciuti seguono §4.6. Il versionamento completo rimane nei file tramite Git.

La review backend segnala ownership assente, singola istanza dati, restore senza evidenza, esposizione pubblica senza autenticazione documentata, resource limits assenti e Quality Gate fallito. Per ridondanza, restore, limiti e qualità: dev/lab bassa, staging media, prod alta oppure critica per criticità alta/critica. Informazioni non dichiarate sono richieste di verifica. La review non esegue comandi e non certifica l'affidabilità.

Il confronto usa due documenti salvati e gli id locali stabili: nodi/relazioni aggiunti, rimossi e modificati, contesto e corpo Markdown. Esclude posizioni, ordine delle liste, identità del documento, titolo della vista, scenario e collegamento alla baseline. Niente migrazioni o operazioni remote.

### 4.3.3 Specializzazioni v0.6 — Product Governance

**backlog_item** — `backlog/BL-<NNN>.md`, item funzionale o infrastrutturale. Campi:

| Gruppo | Campi |
|---|---|
| Classificazione | `item_type` (`feature`, `tech-debt`, `reliability`, `security`, `upgrade`, `ops`, `discovery`), `status` (`idea`, `ready`, `in-progress`, `done`, `dropped`), `horizon` (`now`, `next`, `later`), `owner`, `closed_at`, `interest` (costo del rinvio, per il debito) |
| Pesato tecnico | `impact`, `risk_reduction`, `urgency`, `effort`: interi 1–10 |
| RICE | `rice_reach` (≥ 0), `rice_impact` (0.25, 0.5, 1, 2, 3), `rice_confidence` (50, 80, 100), `rice_effort` (mesi persona, > 0) |
| WSJF | `wsjf_value`, `wsjf_time`, `wsjf_risk`, `wsjf_size`: Fibonacci 1–20 |
| Escalation | `escalation` (`incident`, `regulatory`, `vulnerability`) con `escalation_note` obbligatoria |
| Collegamenti | `assets`, `risks`, `decisions` |

Obbligatori `item_type` e `status`. Un item `done` ha `closed_at`: se manca, il salvataggio usa la data del giorno. Il debito tecnico è il sottoinsieme `item_type: tech-debt`, non un registro separato.

Modelli di priorità, tutti facoltativi e calcolati, mai salvati:

- *Pesato tecnico*: (0,35 × impatto + 0,40 × riduzione del rischio + 0,25 × urgenza) / sforzo. Alta ≥ 2, media ≥ 1, bassa altrimenti. I pesi sono fissi in v0.6 e mostrati accanto a ogni punteggio.
- *RICE*: reach × impatto × confidenza / sforzo. *WSJF*: (valore + criticità temporale + riduzione del rischio) / dimensione. Senza soglie assolute: servono a ordinare.
- *Impatto/sforzo*: quick win (impatto ≥ 6, sforzo ≤ 5), progetto strategico, riempitivo, da ripensare.
- *Contesto operativo*: criticità massima degli asset collegati e punteggio massimo dei rischi aperti collegati.

Ordinamento: le escalation precedono qualsiasi punteggio, poi il punteggio del modello scelto, poi gli item senza dati. Ogni punteggio è mostrato con la formula e i valori usati: rende verificabile la motivazione, non sostituisce la decisione.

**raci** — `raci/RACI-<NNN>.md`. `activities`: lista non vuota di `{ activity, responsible, accountable, consulted?, informed? }`, testo con più persone separate da virgola. Ogni attività ha almeno un Responsible ed esattamente un Accountable. `assets` facoltativo. La vista ricava la matrice persone × attività.

**onboarding** — `onboarding/ONB-<NNN>.md`, piano dei primi 90 giorni. `start_date` obbligatoria, `role`, `tasks`: lista di `{ phase (1–3), task, deliverable?, done? }`. Fasi: 1–30 Discovery & Assessment, 31–60 Stabilizzazione & Prioritizzazione, 61–90 Evoluzione & Governance. Il nuovo piano parte dai deliverable del ruolo e dalle domande per interlocutore, da adattare. Le attività di una fase già trascorsa e non completate risultano in ritardo. Spuntarle salva il file con le regole di §4.6.

**Report periodico.** Composto dai documenti del workspace per un periodo che termina oggi (7, 14, 30 o 90 giorni), in due versioni:

- *Management*: sintesi, escalation, prime 5 priorità, roadmap, completati nel periodo, rischi alti, decisioni, onboarding.
- *Tecnica*: aggiunge prime 10 priorità, tutti i rischi aperti con revisioni scadute, debito tecnico, inventario (asset da verificare, senza team, dati critici senza restore test) e documenti non validi.

Il report dichiara che riflette i dati del workspace, non lo stato dei sistemi. Si salva come Markdown, di default in `reports/`, versionabile con Git.

### 4.4 Validazione

Al caricamento ogni documento viene validato. Un documento non valido **non blocca** il workspace: viene escluso dall'indice e segnalato con file, campo ed errore. Regole v0.1:

- `id`, `kind`, `title` obbligatori; `id` unico.
- `procedure.id` nel formato `RUN-<DOMINIO>-<NNN>`.
- `procedure.risk = destructive` richiede `rollback` non vuoto.
- `procedure.validation = prod-verified` richiede `verified_at`.
- Campi data (`verified_at`, `end_of_support`, `last_restore_test`, `evidence_date`, `review_date`, `closed_at`, `start_date`) in formato `YYYY-MM-DD`.
- Riferimenti tipizzati (v0.3): l'id deve esistere ed essere del kind atteso. Un documento con un riferimento rotto è escluso dall'indice; l'esclusione si propaga a chi dipende da lui, fino a stabilità. Lo stesso controllo vale al salvataggio e all'import.

### 4.5 Indice

`.stratum/index.db` (SQLite, FTS5):

- `documents(id PK, kind, title, path, frontmatter JSON, body, mtime)`
- `documents_fts(title, tags, body)` con tokenizer `unicode61 remove_diacritics 2`.

L'indice si ricostruisce all'apertura del workspace e su richiesta. Cancellarlo non perde dati.

### 4.6 Modifica dei documenti (v0.2)

Procedure e termini del glossario si creano e si modificano dall'app. Regole del backend, indipendenti dalla UI:

- **Validazione prima della scrittura.** Le regole di §4.4 valgono anche in modifica; un documento non valido non viene scritto. L'editor mostra gli stessi errori mentre si scrive.
- **Id stabile.** L'id di un documento esistente non cambia. Un nuovo documento diventa `runbook/<ID>.md` o `glossary/<id>.md`; l'id ammette solo lettere, cifre e `-`.
- **Nessuna sovrascrittura silenziosa.** Ogni documento indicizzato porta una `revision` (hash FNV-1a del file). Se il file su disco è cambiato dopo l'apertura (Git, altro editor), il salvataggio viene rifiutato.
- **Scrittura atomica.** File temporaneo e rinomina.
- **Campi sconosciuti preservati.** L'editor modifica solo i campi che conosce.
- **Versioni delle procedure.** Alla creazione `version: 0.1.0`. A ogni modifica l'utente sceglie correzione (patch), integrazione (minor) o revisione (major); il backend calcola la nuova versione e aggiunge una voce a `history`:

```yaml
version: 0.2.0
history:
  - { version: 0.1.0, date: 2026-12-14, note: Prima stesura }
  - { version: 0.2.0, date: 2026-12-20, note: Aggiunto controllo NetworkPolicy }
```

La storia completa del file resta in Git; `history` è il registro leggibile anche su carta. Validazione aggiuntiva: `version` semver, `history` lista di `{ version, date }`, `verified_at` data `YYYY-MM-DD`.

### 4.7 File di infrastruttura (v0.5)

`infrastructure/` contiene sorgenti reali, non documenti Markdown: manifest YAML, chart Helm, moduli Terraform, bundle Fleet. Restano usabili da kubectl, helm, terraform e Git senza conversioni e non entrano nell'indice FTS.

**Unità di analisi.** Il backend classifica ogni file:

| Tipo | Riconoscimento | Unità |
|---|---|---|
| Fleet | `fleet.yaml` | il file |
| Helm | un antenato contiene `Chart.yaml` | cartella del chart |
| Terraform | `.tf`, `.hcl`, `.tfvars.example` | cartella del modulo |
| Kubernetes | altri `.yaml`/`.yml` | il file (documenti multipli separati da `---`) |

**Analisi statica, nessun comando.** Coerente con la modalità Design (§3): nessun binario esterno, nessun cluster, nessun cloud.

- *Kubernetes*: campi obbligatori, tag immagine mobili (`latest` o assente), limiti di memoria, request, readiness/liveness probe, `privileged`, `hostNetwork`/`hostPath`, `runAsNonRoot`, Secret con valori in chiaro, Service il cui selector non corrisponde a nessun workload del file (endpoint vuoti → 503), Ingress verso Service inesistenti.
- *Helm*: `Chart.yaml` (apiVersion v2, nome, semver, kubeVersion), render locale di ogni template con un motore Go template + funzioni Helm/Sprig (`include`, `tpl`, `toYaml`, `nindent`, `lookup` vuoto come `helm template`…), contesto fisso (release `release-name`, namespace `default`, Kubernetes 1.33), limiti di tempo, output e ricorsione. Gli errori puntano a file e riga del template; il risultato passa dalle regole Kubernetes.
- *Terraform*: parsing HCL, inventario dei blocchi (provider, module, resource, data, variable, local, output) con file e riga, grafo delle dipendenze dai riferimenti, vincoli di versione di Terraform/provider/moduli, backend remoto con locking e cifratura, variabili sensibili, endpoint EKS pubblico senza CIDR, database pubblici/senza backup/cifratura/snapshot finale, security group aperti a `0.0.0.0/0`.
- *Fleet*: chiavi note di `fleet.yaml`, namespace, release Helm, versione del chart, selettori dei target.

L'analisi usa anche i buffer non salvati, così i rilievi seguono la scrittura. I risultati sono statici: non sostituiscono `terraform plan`, un test in laboratorio o una review.

**Salvataggio.** Stesse garanzie di §4.6: revisione FNV-1a, nessuna sovrascrittura di modifiche esterne, scrittura atomica. In più, un file con un possibile segreto in chiaro (chiave sensibile con valore letterale, variabile d'ambiente sensibile, `kind: Secret` con dati, chiavi private PEM, token AWS/GitHub/Slack/Stripe) non viene scritto; riferimenti (`existingSecret`, `*_arn`, `${...}`, `{{ ... }}`, segnaposto `<...>`) sono ammessi.

**Template.** Inclusi nell'app (`content/templates/`): servizio web Kubernetes, chart Helm di servizio, cluster EKS con moduli `terraform-aws-modules` vincolati, bundle Rancher Fleet. Creano file nuovi in `infrastructure/<tipo>/<nome>/`, non sovrascrivono nulla e superano l'analisi senza avvisi. Gli input dei moduli vanno verificati sulla documentazione della versione scelta.

### 4.8 Engineering Lab (v0.7)

Un laboratorio riproduce un incidente su Kubernetes locale, lo fa diagnosticare con una procedura del runbook e ne verifica la correzione. È l'unica parte dell'app che esegue comandi (modalità Lab, §3).

**Definizione.** I laboratori sono contenuto dell'app, in sola lettura: `content/labs/<id>/` con `lab.yaml`, `guide.md` e i manifest. `lab.yaml` dichiara titolo, livello, durata, tecnologie, immagini, procedure esercitate (`procedures`, id di runbook) e:

| Chiave | Contenuto |
|---|---|
| `stages` | fasi in ordine: `setup`, `incident`, `solution`. Ognuna applica manifest (`apply`), attende rollout (`wait: [deployment/x]`) e richiede check (`expect`) |
| `checks` | `get` (argomenti di `kubectl get`) oppure `exec` (`target: deployment/x`, comando nel container); esito con `contains` o `equals`; ripetuto ogni 3 s fino a `within` secondi |
| `diagnose` | comandi di sola lettura (`get`, `describe`, `logs`, `events`) offerti durante la diagnosi, nell'ordine dei passi della procedura |

**Esecuzione.** Un cluster kind dedicato, `stratum-lab`, con un namespace per laboratorio (`lab-<id>`). La prima fase ricrea il namespace da zero: ogni esercizio parte da uno stato noto. *Verifica la mia correzione* esegue i check della soluzione senza applicare nulla, per le correzioni fatte dall'utente dal proprio terminale. *Esegui tutte le fasi* è il test automatico: fasi in ordine, si ferma alla prima non superata. Se tutte le fasi passano, l'app rimanda alle procedure esercitate; promuoverle a `lab-tested` resta una scelta dell'utente nell'editor.

**Gate (backend).**

- Programmi: solo `kind`, `kubectl` e `docker` (versione e stato del demone). Argomenti costruiti dal backend a partire da definizioni incluse nell'app; il frontend passa solo id del laboratorio, fase o indice del comando di diagnosi. Nessun testo libero arriva a un processo.
- Kubeconfig dedicato nella cartella dati locale dell'app (`<app_local_data_dir>/lab/kubeconfig`), passato con `--kubeconfig` e come `KUBECONFIG`: il kubeconfig e i contesti dell'utente non vengono letti né usati.
- Ogni `kubectl` è forzato su quel file, contesto `kind-stratum-lab` e namespace del laboratorio. Le definizioni non possono usare `--kubeconfig`, `--context`, `--cluster`, `--server`, `--user`, `--token`, `--as`, `--namespace`/`-n`, `-A`, `--insecure-skip-tls-verify`. Prima di ogni fase il server del contesto deve essere su loopback (`127.0.0.1`, `localhost`, `::1`).
- Manifest applicati via stdin, solo tipi namespaced ammessi (Deployment, Service, ConfigMap, Pod, Job, StatefulSet, PodDisruptionBudget), senza `metadata.namespace`, `hostNetwork`/`hostPID`/`hostIPC`, `hostPath` o container privilegiati. Le definizioni sono validate anche dai test.
- L'unico cluster che l'app crea o elimina è `stratum-lab`.
- Un'operazione di laboratorio alla volta; timeout per comando; nessuna finestra di console su Windows.

**Audit.** Ogni comando eseguito, compresi i controlli di stato, è aggiunto a `audit/lab-YYYY-MM.jsonl` nel workspace: ora UTC, laboratorio, riga di comando (con il percorso del kubeconfig sostituito da `<lab-kubeconfig>`), codice di uscita, durata. Il file non è un documento e non si modifica dall'app.

**Laboratori inclusi.**

| Id | Incidente | Procedura |
|---|---|---|
| `http-503` | Gateway HAProxy → Service → Pod. Un rilascio cambia il selector del Service, gli EndpointSlice si svuotano, il gateway risponde 503. Correzione: selector allineato alle label dei Pod | RUN-K8S-023 |
| `oom-killed` | Servizio con limite di 64 Mi; la configurazione porta il batch da 16 a 160 MB, il container nuovo termina con `OOMKilled` mentre il vecchio resta in servizio. Correzione: limite a 256 Mi | RUN-K8S-024 |

Al posto di ingress-nginx (ritirato) il gateway è HAProxy, che risponde 503 allo stesso modo quando il backend non ha istanze. Ogni guida dichiara cosa è simulato: kind non è EKS.

### 4.9 Live Discovery (v0.8)

Connessioni in sola lettura agli ambienti che l'utente autorizza (modalità Discovery, §3). Il risultato serve a censire (§4.3.1) e a correlare qualità e affidabilità; non cambia nulla negli ambienti letti.

**Connessioni.** `discovery/connections.yaml` nel workspace a cui appartengono: un workspace personale non vede le connessioni di uno aziendale. Nessun segreto nel file.

| Tipo | Campi |
|---|---|
| `kubernetes` | `id`, `label`, `context` (contesto del kubeconfig dell'utente), `cluster` (nome scritto negli asset), `environment`, `namespaces` (vuoto = tutti tranne `kube-*`) |
| `sonarqube` | `id`, `label`, `url`, `projects` (vuoto = tutti quelli visibili al token). Token nel portachiavi del sistema (Credential Manager, Keychain, Secret Service), una voce per workspace e connessione, rimossa con la connessione |

**Kubernetes.** Usa `kubectl` con le credenziali che l'utente ha già (kubeconfig e plugin di autenticazione). Stratum legge del kubeconfig solo i nomi dei contesti.

- Comandi ammessi: `config get-contexts -o name`, `version`, `get namespaces`, `get` su Deployment, StatefulSet, DaemonSet, CronJob, Service, Ingress. Mai Secret, ConfigMap, `exec`, `logs`, scritture. Il backend rifiuta qualsiasi altro argomento prima di eseguire.
- Sanitizzazione per allowlist: ogni oggetto viene ricostruito campo per campo (nome, namespace, label non sensibili, immagini, risorse, presenza delle probe, security context, `hostPath`, selector, porte, host e backend degli Ingress, repliche). Variabili d'ambiente, `args`, `command`, annotazioni, dati dei volumi e `managedFields` non vengono mai salvati.
- Il risultato (`discovery/<id>.json`) contiene workload con Service, tipi di Service e host Ingress collegati, più i rilievi delle regole Kubernetes di §4.7 applicate allo stato reale, namespace per namespace.

**Import nell'inventario.** Per ogni workload: *nuovo*, *da aggiornare* o *invariato*, abbinato a un asset tramite `source_ref` (o l'id proposto `k8s-<cluster>-<namespace>-<nome>`). Un workload nuovo può essere collegato a un asset scritto a mano.

- Campi del connettore: `evidence: detected`, `evidence_date`, `version` (tag dell'immagine principale), `cluster`, `namespace`, `source_ref`, ambiente aggiunto a `environments`.
- Al primo import, stime da confermare: `asset_type` (dall'immagine: database, coda, cache, gateway, servizio), `exposure` (Ingress, LoadBalancer o NodePort = pubblica) e la criticità scelta dall'utente.
- Owner, criticità, SLO, backup e descrizione già scritti non vengono toccati. Il salvataggio passa da §4.6: validazione, controllo di revisione, scrittura atomica.
- Gli asset importati da un cluster e non più presenti nei namespace letti sono segnalati, non modificati né eliminati.

**SonarQube.** Solo `GET` su `api/server/version`, `api/components/search`, `api/qualitygates/project_status`, `api/measures/component`, con token Bearer (SonarQube 10 o successivo). Vincoli:

- HTTPS obbligatorio; HTTP solo verso `127.0.0.1`, `localhost` e `::1`.
- Nessun redirect seguito; URL con credenziali rifiutati; timeout di 20 s.

Collegare un progetto a un asset scrive `sonar_project`, `quality_gate`, `coverage` e `quality_checked_at`.

**Quality & Reliability.** Una riga per asset con criticità, Quality Gate, coverage, vulnerabilità, debito tecnico (`sqale_index`, giorni da 8 ore), errori e avvisi live del workload collegato e rischio aperto più alto. L'ordine è un ordine di lettura, non una priorità: criticità (1–4) × segnali. I pesi dei segnali sono gate non superato 3, vulnerabilità 2, errori live 2, rischio ≥ 15 2, avvisi live 1, coverage sotto il 60% 1. La priorità resta nel backlog (§4.3.3).

**Audit.** `audit/discovery-YYYY-MM.jsonl`: ora UTC, connessione, riga di comando o `GET /percorso` (senza query né token), esito, durata.

**Concorrenza.** Letture, salvataggi ed eliminazioni di connessioni si escludono a vicenda nel backend; il risultato si scrive solo a lettura riuscita, con un file temporaneo per scrittura, e sostituisce il precedente in modo atomico. Una connessione si esegue (o se ne legge il risultato) solo se è valida così com'è in `connections.yaml`, che resta modificabile a mano.

### 4.10 Connettori (v0.9)

Stessi principi di §4.9: richieste fisse scelte dal backend, mai dalla UI; sanitizzazione per allowlist; audit senza credenziali; nessun segreto nel workspace. Le password restano nel portachiavi byte per byte (i token API vengono ripuliti dagli spazi). Il risultato si salva solo se la lettura riesce; un errore lascia l'ultimo risultato. Le letture PostgreSQL e MongoDB hanno una scadenza complessiva di 120 s e girano su un runtime proprio: allo scadere la lettura viene cancellata davvero, con task del driver interrotti e socket chiusi, senza altre richieste. HTTP: 20 s per richiesta; AWS CLI: 60 s per comando, poi il processo viene terminato.

| Tipo | Campi | Credenziale |
|---|---|---|
| `postgresql` | `host`, `port` (5432), `database` (`postgres`), `user`, `tls` (`verify` o `disable`), `environment` | password nel portachiavi; basta un ruolo con `pg_monitor` |
| `mongodb` | `uri` (senza credenziali), `user` (vuoto = senza autenticazione), `database` di autenticazione (`admin`), `environment` | password nel portachiavi; basta `clusterMonitor` |
| `rabbitmq` | `url` della Management API, `user`, `environment` | password nel portachiavi; basta il tag `monitoring` |
| `rancher` | `url`, `environment` | API token nel portachiavi |
| `aws` | `profile` (vuoto = predefinito), `regions`, `environment` | nessuna: la AWS CLI v2 dell'utente con il suo profilo SSO o CLI; basta `ReadOnlyAccess` |

- **PostgreSQL.** Sessione con `default_transaction_read_only=on` e `statement_timeout` imposti all'avvio. Solo query fisse su `version()`, `pg_is_in_recovery()`, `pg_database` (dimensione dove il ruolo può connettersi), `pg_settings` per un elenco chiuso di parametri (mai `archive_command` o altri che possono contenere credenziali), `pg_stat_replication`, `pg_extension`, conteggio di `pg_stat_activity`. TLS obbligatorio con certificato verificato sull'archivio del sistema; TLS disattivabile solo verso questo computer. Rilievi: fine supporto della community per data (tabella delle major, avviso a meno di un anno), `ssl` off, `password_encryption` md5, `archive_mode` off, primario senza repliche, connessioni oltre l'80%.
- **MongoDB.** Solo `hello`, `buildInfo`, `replSetGetStatus`, `replSetGetConfig` (voti), `listShards` e `listDatabases`. Connection string senza credenziali; remoto solo con TLS (`tls=true` o `mongodb+srv` senza `tls=false`); rifiutate `tlsInsecure`, `tlsAllowInvalidCertificates`, `tlsAllowInvalidHostnames` e `authMechanismProperties` (può contenere credenziali), con le opzioni lette come le legge il driver: percent-decodificate e senza distinzione di maiuscole. Ciò che non si riesce a leggere è registrato come lacuna, mai come topologia sana. Rilievi: versione fuori supporto, istanza standalone, meno di 3 membri votanti, membri non sani, lacune.
- **RabbitMQ.** `GET` su `api/overview`, `api/nodes`, `api/queues` (elenco completo, senza paginazione) con colonne limitate; di code e nodi si salvano nomi, contatori, tipo e presenza di una dead-letter exchange, mai argomenti, policy o messaggi. Rilievi: allarmi di memoria, disco e partizione, nodi fermi, nodo singolo, backlog oltre 1000 messaggi senza consumer, code classiche in un cluster, code senza dead-letter exchange.
- **Rancher.** `GET` su `v3/settings/server-version`, `v3/clusters`, `v3/projects` con token Bearer. Le pagine successive si seguono solo sullo stesso server ed endpoint, fino a 20; oltre, o altrove, la lettura fallisce. Rilievo: cluster non `active`.
- **AWS.** Solo `aws sts get-caller-identity`, `eks list-clusters|describe-cluster|list-nodegroups|describe-nodegroup`, `rds describe-db-instances`, `ec2 describe-vpcs`, con `--profile`, `--region`, `--output json`; `--endpoint-url`, `--debug` e simili rifiutati. Una regione o un servizio non leggibile non ferma gli altri: il risultato elenca gli ambiti letti per intero (`regione/servizio`) e, per gli altri, solo il codice d'errore AWS. Rilievi: endpoint EKS pubblico aperto, log del control plane, node group su versione diversa, capacità in produzione, RDS pubblico, non cifrato, senza backup, senza Multi-AZ in produzione, senza deletion protection, VPC di default.

**Import.** Ogni connettore produce elementi con identità stabile (`source_ref`) e id proposto che la contiene (account, regione, host). L'abbinamento è per `source_ref`, poi per id solo se l'asset con quell'id non proviene da altro: un id già usato da un asset rilevato altrove, o da due elementi della stessa lettura, è un *conflitto* che richiede un collegamento esplicito. «Non più rilevati» vale solo negli ambiti letti per intero (namespace Kubernetes, server Rancher, regione/servizio AWS). Campi del connettore: evidenza, data, versione, collocazione (`cluster`, `namespace`, `aws_account`, `region`), ambiente; il resto resta dell'utente.

### 4.11 Backup e ripristino (v1.0)

*Backup del workspace…* scrive un `.zip` fuori dal workspace con tutti i file del workspace e `stratum-backup.json` (formato, versione dell'app, data, manifest del workspace, elenco dei file con dimensione e checksum FNV-1a 64: integrità, non autenticità). Restano fuori l'indice `.stratum/` (si ricostruisce), `.git/` e ciò che non deve mai uscire: `*.tfstate*`, `*.tfplan`, `*.tfvars(.json)`, `.terraform/`, `.env*`, file temporanei, link simbolici. Il rapporto elenca i percorsi esclusi, mai il loro contenuto. Le credenziali stanno nel portachiavi e non sono mai nel workspace, quindi nemmeno nel backup.

*Ripristina da backup…* scrive solo in una cartella vuota o nuova e poi la apre come workspace, con lo stesso tipo (`personal`/`company`) del backup. Accetta solo i file dichiarati nel manifest con dimensione e checksum uguali; rifiuta percorsi assoluti, con `..` o con lettere di unità, link, file esclusi, file non dichiarati o mancanti, archivi oltre 4 GiB o 100 000 file. Un ripristino fallito non lascia niente nella cartella.

### 4.12 Command Studio (v1.1)

Comandi operativi generati da un catalogo dichiarativo incluso nell'app (`content/commands/<tecnologia>.yaml`, 59 comandi per Kubernetes, Helm, PostgreSQL, MongoDB, RabbitMQ, AWS, Docker, Redis, Terraform). Stratum **non esegue** i comandi: li mostra, li copia e li esporta.

Ogni voce ha id stabile, operazione (`discovery`, `diagnostics`, `status`, `logs`, `resources`, `troubleshooting`, `dependencies`, `backup`, `restore`, `health`, `upgrade`, `rollout`, `rollback`, `failover`, `config`, `performance`, `security`), rischio a quattro livelli (`read-only`, `reversible`, `potentially-destructive`, `destructive`), scopo, spiegazione, privilegi, impatto, versioni, prerequisiti, output atteso, interpretazione, errori comuni, comandi successivi, rollback (obbligatorio se non sola lettura), riferimenti ufficiali `https` e passi come vettori di argomenti con segnaposto `{param}` da un elenco chiuso. Il catalogo è validato al caricamento: parametri sconosciuti, virgolette doppie negli argomenti (non passano integre a PowerShell 5.1), caratteri di controllo, riferimenti mancanti o successivi inesistenti lo rendono non valido.

**Parametri.** Presi solo da fatti dell'asset: `source_ref` rilevato (contesto, namespace, tipo e nome del workload; host e porta; regione, cluster EKS, istanza RDS), `cluster`, `namespace`, `region`, `helm_chart`. Nessuna deduzione dai nomi; il contesto kubectl derivato dal nome del cluster è segnalato come da verificare. L'utente può modificarli nella vista senza cambiare l'asset. Valori con caratteri di controllo o oltre 512 caratteri sono rifiutati.

**Resa.** Bash: parola nuda solo con caratteri sicuri, altrimenti apici singoli con `'\''`. PowerShell: parola nuda solo con `[A-Za-z0-9_./:=+-]`, altrimenti letterale tra apici singoli con `''`. Un valore non può diventare sintassi di shell. Un parametro mancante resta un segnaposto `<nome>`. L'output su file usa `>` in Bash e `Out-File -Encoding utf8` in PowerShell, solo per testo.

**Export.** `.sh`, `.ps1` o `.md` (estensione verificata). Gli script riportano destinazione (ambiente, contesto, namespace, profilo, regione, host), avvertono se l'ambiente è `prod` e ci sono modifiche, si fermano prima del primo comando se mancano parametri, chiedono conferma prima di ogni comando non in sola lettura e, in PowerShell, si fermano al primo codice di uscita non zero. Il Markdown include metadati, entrambe le shell e i riferimenti. Nessuna credenziale: gli strumenti la chiedono o la leggono dall'ambiente dell'utente (`.pgpass`, `REDISCLI_AUTH`, profilo AWS).

### 4.13 Architecture Studio: palette, relazioni tipizzate e versionamento (v1.2)

**Palette.** `content/components/<n>-<categoria>.yaml` (Infrastructure, Kubernetes, Application, Data & Messaging, Platform Engineering, Observability & Security), 99 componenti, ciascuno con tipo C4 predefinito, tipo operativo, tecnologie di Command Studio e proprietà tipizzate. Un nodo può indicare `component` e `properties`; le proprietà sono validate rispetto al componente. Il tipo operativo del componente e le sue proprietà alimentano la review dopo i fatti dichiarati e l'inventario.

**Relazioni.** Facoltativi su ogni relazione: `kind` (http, tcp, database, messaging, streaming, replication, backup, monitoring, authentication, secret, deployment, storage, routing, dependency), `protocol`, `port`, `auth`, `encrypted`, `criticality`. Direzione: l'origine usa o dipende dalla destinazione. Nuove regole: collegamento esplicitamente non cifrato su tipi che trasportano dati o credenziali; elemento senza monitoraggio, solo se la vista modella il monitoraggio.

**Blast radius.** Per un elemento: chi ne dipende, direttamente o a catena, con la distanza. Monitoraggio, backup e deployment non propagano il guasto. Mostrato in elenco e sul canvas con testo e bordo, non solo colore.

**Versionamento.** Snapshot: `<id>-snap-<n>`, AS-IS con `snapshot_of` e `snapshot_date`, immutabile. Alternative TO-BE con `baseline` (AS-IS di lavoro o snapshot) e `branch_status`. Promozione: richiede `implemented_on`, `verified_on`, un ADR accettato che citi la proposta e la conferma dell'utente; congela l'AS-IS, sposta le alternative sorelle sullo snapshot, aggiorna l'AS-IS (`promoted_from`, `promoted_on`), marca la proposta `promoted` in sola lettura. Nessuna azione sull'infrastruttura.

**Confronto.** Oltre alle differenze per id: rischi introdotti e mitigati (review delle due versioni), overlay sul canvas con aggiunti (+), modificati (~) e rimossi (−, attenuati).

**Editor.** Palette con ricerca, proprietà tipizzate, relazioni tipizzate, annulla/ripeti (Ctrl+Z, Ctrl+Y; le modifiche continue a uno stesso campo sono un passo), minimappa. **Export** SVG e PNG del documento salvato. Da un elemento, *Comandi operativi* apre Command Studio con l'asset collegato o le tecnologie del componente.

### 4.14 Runbook Library, alberi decisionali e pubblicazione (v1.3)

**Libreria universale.** `content/library/<dominio>/UNI-<DOMINIO>-<NNN>.md`, `runbook_type: universal`, inclusa nell'app, in sola lettura, consultabile offline. Campi obbligatori oltre a quelli delle procedure: `version`, `versions`, `permissions`, `last_reviewed`, `approval`, `rollback`, fonti con URL https. Sezioni obbligatorie del corpo: Scopo, Quando usarla, Checklist preliminare, Procedura, Output atteso e interpretazione, Errori frequenti, Verifiche finali e criteri di successo, Rollback, Escalation. *Copia nel workspace* crea `RUN-<DOMINIO>-<NNN>` (primo numero libero) con `runbook_type: project`, `approval: draft`, `derived_from: <id>@<versione>`.

**Tipologie e approvazione.** `runbook_type`: universal (solo id `UNI-`), project (predefinito), component (richiede `assets`), incident. `approval`: draft, under-review, approved (richiede `reviewer`), validated (richiede `last_tested`), outdated, archived. Facoltativi: `owner`, `reviewer`, `last_reviewed`, `last_tested`, `versions`, `permissions`, `assets`, `architectures`.

**Albero decisionale.** `decision_tree: {title, start, nodes: [{id, question, hint?, command?, answers: [{label, next | outcome}]}]}`; da 1 a 100 passi, da 1 a 8 risposte; aciclico, ogni passo raggiungibile, `command` esistente nel catalogo di Command Studio. Navigazione interattiva con note; il percorso si copia in Markdown e non viene salvato.

**Pubblicazione.** Formati `markdown` e `html` oltre ai PDF, stesso contenuto: tabella dei metadati, corpo, albero come passi numerati, riferimenti. Capitoli nell'ordine ricevuto. HTML autonomo: CSS inline, CSP `default-src 'none'`, HTML grezzo dei documenti reso come testo, link solo http(s) o ancore, nessuna immagine remota.

### 4.15 Backup & DR Studio e Backup Validation Lab (v1.4)

**Strategia** `backup_strategy`, id `BKS-NNN`, cartella `backup/`. Obbligatori: `technology` (postgresql, mongodb), `method` compatibile (postgresql: logical-dump, physical-pitr, managed-snapshot; mongodb: logical-dump-oplog, filesystem-snapshot, managed-backup), `rpo_minutes`, `rto_minutes`, `frequency_hours`, `retention_days` positivi. `log_interval_minutes` obbligatorio per i metodi continui (physical-pitr, managed-backup) e rifiutato per gli altri. Facoltativi: `asset`, `owner`, `data_gb`, `growth_gb_month`, `cost_month`, `rto_estimate_minutes`, `complexity`, `copies`, `media_types`, `restore_test_days` (1..3650), `offsite`, `encrypted`, `immutable`, `deletion_protection` (booleani), `destination`, `backup_window`, `dependencies`.

**Valutazione** (calcolata, non salvata): RPO teorico (frequenza, o intervallo del log per i metodi continui), copie conservate, storage stimato con la crescita, regola 3-2-1, rilievi (RPO/RTO di progetto, 3-2-1, immutabilità, cifratura, responsabile, backup logico oltre 500 GB, metodo non coperto dal laboratorio). Stato dal report più recente: `not-tested`, `verified`, `partial`, `failed`, `inconclusive`, `blocked`; `outdated` se l'impronta della strategia (tecnologia, metodo, frequenza, retention, RPO, RTO, intervallo del log) è cambiata dopo il report; `stale` oltre `restore_test_days` (predefinito 90). Una strategia senza report è *non verificata*.

**Laboratorio.** Scenari: `pg-dump` (pg_dump -Fc, perdita del database, pg_restore), `pg-pitr` (pg_basebackup + WAL archiving, tabella cancellata, recovery a `recovery_target_time`), `mongo-dump-oplog` (replica set a un membro, mongodump --oplog, perdita del database, mongorestore --oplogReplay). Container `postgres:17` e `mongo:8.0` con `--network none`, nessuna porta pubblicata, label `stratum.drlab=<run>`, rimossi a fine esecuzione anche in caso di errore. Dati sintetici deterministici (1 000–1 000 000 ordini, clienti = ordini/10, FK, indice, ruolo `app_reader`). Prima del backup: conteggi, checksum ordinati per chiave, integrità referenziale, indici, permessi, test funzionale; tre marker con timestamp del database; dopo il backup cinque marker. RPO osservato = istante dell'evento (orologio del database) − ultimo marker ripristinato; scritture perse contate. RTO misurato dall'evento al test funzionale superato sul dato ripristinato. Un comando per riga in `audit/drlab-AAAA-MM.jsonl`.

**Esito** `passed` se tutte le verifiche passano e RPO/RTO osservati e RPO di progetto rispettano i requisiti; `partial` se le verifiche passano ma un obiettivo no; `failed` se una verifica fallisce o un passo si interrompe dopo il backup; `blocked` se il laboratorio non parte; `inconclusive` senza misure. **Report** `backup_report`, id `BVR-NNN`, cartella `backup-reports/`: generato solo dal laboratorio, mai modificabile dall'editor; contiene strategia e impronta, versioni, risorse, dataset, tempi, RPO/RTO richiesti e osservati, verifiche, problemi, limiti, raccomandazioni, data della prossima verifica, log dei comandi.

### 4.16 Configuration Studio e import nel modello (v1.5)

**Generazione.** Da una vista salvata, destinazione `kubernetes`, `helm` o `compose`, con namespace (DNS-1123), registro e tag delle immagini (tag diverso da `latest`). Elementi generati: applicazioni della palette (Node.js, Java, Spring Boot, PHP, microservice, batch, legacy) e, solo in Compose, PostgreSQL, MongoDB, RabbitMQ e Redis; senza componente vale la tecnologia, dichiarata come deduzione. Kubernetes: Namespace e NetworkPolicy default-deny; per applicazione Deployment (o CronJob/Job per i batch), Service se c'è una porta, probe HTTP dall'endpoint di health o TCP, PodDisruptionBudget con almeno 2 repliche, Ingress con TLS se l'esposizione è public o partner, NetworkPolicy che ammette solo le applicazioni collegate da una relazione e il controller ingress. Dipendenze: variabili `<DEST>_HOST/_PORT` e credenziali da `secretKeyRef` a `<dest>-credentials`; verso applicazioni `<DEST>_URL`. Relazioni monitoring, backup e deployment ignorate. Helm: stesso contenuto con immagine, repliche, risorse e host in `values.yaml`. Compose: immagini ufficiali con versione dal modello, volumi, healthcheck, `depends_on` con `service_healthy`, password come `${VAR:?…}`, porte pubblicate solo su 127.0.0.1, `read_only` e `no-new-privileges`.

**Garanzie.** Output deterministico (nessuna data, chiavi in ordine fisso); nessun segreto (blocco se la scansione trova un valore in chiaro); valori ipotizzati (risorse iniziali, repliche, host, controller ingress, versioni assenti) e prerequisiti (Secret, variabili .env) elencati nell'anteprima e nel README generato. File in `infrastructure/generated/<vista>/<destinazione>/`, ognuno con l'hash del contenuto: rigenerando, un file modificato a mano è un *conflitto*, non viene sovrascritto senza una scelta esplicita file per file; i file non più prodotti sono segnalati e non cancellati.

**Validazione statica.** Lint Kubernetes esistente, render Helm in-process con lint dei manifest, lint Compose (immagini senza tag, `depends_on` verso servizi inesistenti, privilegi, socket Docker, rete host, porte su tutte le interfacce, servizi con volumi senza healthcheck). `docker compose config --quiet` a richiesta, con le variabili riempite da un segnaposto: interpreta il file, non avvia container; registrato nell'audit `config`.

**Import.** Fonti: Compose, YAML Kubernetes, cartella di un chart Helm (render con i values predefiniti, subchart esclusi), Terraform plan JSON (`planned_values`; uno state è rifiutato). La fonte è letta dove si trova, mai copiata. Relazioni solo da riferimenti espliciti: `depends_on`/`links`, selettori dei Service, backend degli Ingress, variabili d'ambiente il cui valore nomina un Service, riferimenti delle espressioni Terraform. Valori di variabili, Secret e attributi sensibili del plan non letti né salvati. Il risultato è una bozza AS-IS aperta nell'editor, con la provenienza nel corpo (fonte, metodo, istante, impronta) e lo stato *dichiarato dalla fonte*.

### 4.17 Architecture Validation Lab (v1.6)

**Topologia e sicurezza.** Da una vista salvata (`architecture`), o da una vista TO-BE affiancata alla sua baseline AS-IS, il laboratorio costruisce un progetto Docker Compose (`stratum-vlab-<run>`) sulla macchina locale: le applicazioni del modello sono sostituite da un servizio di prova (`node:24-alpine`, `read_only`, `no-new-privileges`, `restart: on-failure`, fino a 5 repliche dichiarate dal modello) che risponde `200` solo se tutte le dipendenze modellate rispondono (HTTP verso altre applicazioni, TCP verso database e broker); database e broker (`postgres`, `mongo`, `rabbitmq`, `redis`) usano le immagini ufficiali come istanza singola vuota con password generata per l'esecuzione. Tutti i servizi stanno sulla rete `lab` con `internal: true`; solo un servizio `edge` pubblica una porta casuale su `127.0.0.1`. Progetto, container, reti e volumi vengono rimossi a fine esecuzione anche in caso di errore; ogni comando `docker` / `docker compose` è registrato in `audit/vlab-AAAA-MM.jsonl`.

**Scenari di guasto** (catalogo fisso, nessun comando libero): `instance-crash` (terminazione di una replica applicativa con riavvio automatico), `instance-loss` (stop di una replica per la finestra del guasto e riavvio), `dependency-down` (stop di tutte le istanze di un'applicazione, database o broker e riavvio), `network-partition` (disconnessione dalla rete `lab` e riconnessione con alias del servizio), `latency` (ritardo di 400 ms iniettato nel servizio di prova, dichiarato come *simulato*). Durata del guasto 5–120 s; soglie configurabili per disponibilità minima (0–100 %), tempo di recupero massimo (1–600 s) e p95 massimo (1–60 000 ms).

**Misure ed esito.** Un client sequenziale interroga `edge` ogni 250 ms in tre fasi: riferimento (10 s dopo il warm-up), finestra del guasto, recupero (fino a 3 risposte `200` consecutive o 60 s). Si misurano disponibilità per fase, error rate, interruzione più lunga, tempo di recupero, latenza p50/p95, throughput durante il guasto, CPU e memoria del progetto (`docker stats`). Esiti: `passed`, `partial`, `failed`, `not-applicable` (elemento assente o non compatibile con lo scenario), `inconclusive` (riferimento non stabile), `blocked` (Docker assente o errore di esecuzione).

**Report** `validation_report`, id `VLR-NNN`, cartella `validation-reports/`: generato solo dal laboratorio, mai modificabile dall'editor (`doc_save` lo rifiuta); contiene esito, scenario, tabella comparativa delle misure (con sezione *Confronto* se eseguito su TO-BE e baseline), criteri richiesti e osservati, servizi avviati, log dei comandi, ambiente host, limiti espliciti (livello 4, integrazione locale). Ogni esecuzione registra l'impronta della vista: se una vista cambia dopo il test o viene eliminata, il report risulta *obsoleto*.

### 4.18 Migration Studio (v1.7)

**Piano di migrazione** `migration_plan`, id `MIG-NNN`, cartella `migrations/`. Strategia (`big-bang`, `strangler-fig`, `blue-green`, `canary`, `parallel-run`, `expand-contract`), stato (`draft`, `planned`, `in-progress`, `completed`, `rolled-back`), ambiente, architetture `source_architecture` e `target_architecture` (distinte), asset, `rollback_trigger`, `phases` (nome, durata, verifica, `rollback_step`, stato `done`), `checks` Go/No-Go (categoria, `required`, `passed`). La valutazione (`migration_assess`) calcola durata stimata, copertura rollback e verifiche, incrocia evidenze reali (Validation Lab su target, restore verificati sugli asset, rischi critici aperti) ed emette `ready`, `conditional` o `not-ready`.

### 4.19 Observability Studio (v1.7)

**SLO** `slo`, id `SLO-NNN`, cartella `observability/`. Indicatore (`availability`, `latency`, `error-rate`, `saturation`, `freshness`, `throughput`), `target_pct` (0..100 esclusi), `window_days` (1..365), soglia opzionale, owner, `asset`, `architecture`, `runbook`, `sli_query`, `dashboard_url` (`https://`). Calcola error budget (percentuale, minuti nella finestra, errori ammessi su 100k richieste), politiche multi-window burn-rate (14.4× 1h/5m page, 6× 6h/30m page, 1× 3d/6h ticket), copertura Golden Signals per asset, e genera snippet YAML deterministici e senza segreti per Prometheus Alert Rules e OpenTelemetry Collector.

### 4.20 Production Readiness Review (v1.7)

**Readiness review** `readiness_review`, id `PRR-NNN`, cartella `readiness/`, integrata in Product Governance. Checklist sui 6 pilastri (`architecture`, `backup-dr`, `observability`, `security`, `operations`, `deployment`), stato per voce (`pending`, `passed`, `failed`, `waived` — deroga con motivazione obbligatoria in `note`; approvazione con `reviewer` e `review_date`). La valutazione (`readiness_evaluate`) combina la checklist con le evidenze reali del workspace (Validation Lab, backup verificati, SLO, runbook approvati, rischi critici, piano di migrazione) ed emette `approved`, `conditional` o `blocked`.

### 4.21 Export Builder, DOCX e Document Bundle sanitizzato (v1.7)

**DOCX** (`.docx`, OOXML generato in-process via `zip`, senza binari esterni): disponibile sia in Runbook Studio (`runbook_export`, formato `docx`) sia nell'Export Builder. **Export Builder** seleziona documenti multi-area con profili (`handbook`, `executive`, `audit`, `custom`), ordine dei capitoli modificabile, formati `docx`, `pdf`, `html`, `markdown` e `bundle` (`.zip` contenente `manifest.json` con hash per file e report di sanitizzazione, `README.md`, output combinati nei 4 formati, file sorgenti sanitizzati `docs/` e diagrammi `diagrams/*.svg`). **Sanitizzazione** (`none`, `standard`, `strict`): oscura segreti (via `secrets::scan` e token), IPv4/CIDR (preservando loopback), host interni (`.internal`, `.local`, `.corp`, `.lan`, `.svc.cluster.local`), email, account AWS negli ARN e (in `strict`) percorsi locali, restituendo i conteggi esatti per categoria.

### 4.22 Environment Doctor completo, Dark Mode e connettori Prometheus/Grafana (v2.0)

**Environment Doctor** (`environment_doctor`): vista dedicata che controlla in sola lettura presenza e versione degli 8 strumenti CLI (`docker`, `docker compose`, `kind`, `kubectl`, `helm`, `terraform`, `aws`, `git`), stato e risorse del demone Docker (CPU, RAM), cache delle 5 immagini dei laboratori (`node:24-alpine`, `postgres:17`, `mongo:8.0`, `haproxy:3.2-alpine`, `busybox:1.37`) e indicazioni di installazione.

**Connettori Prometheus e Grafana (sola lettura):** stesse regole dei connettori v0.9 (HTTPS obbligatorio, HTTP solo su loopback, nessun redirect, audit in `audit/discovery-*.jsonl`, campi ricostruiti da allowlist). Prometheus legge `/api/v1/status/buildinfo`, `/api/v1/targets?state=active` e `/api/v1/rules` (token Bearer nel portachiavi, facoltativo su istanze locali non autenticate), rilevando target `down`, alert `firing` e assenza di regole. Grafana legge `/api/health`, `/api/datasources` (escludendo `basicAuthPassword` e `secureJsonData`), `/api/search?type=dash-db&limit=200` e `/api/v1/provisioning/alert-rules`, rilevando DB non sano, datasource/dashboard assenti e datasource remote in chiaro HTTP.

**Dark Mode:** tema `Chiaro` / `Scuro` / `Sistema` persistito in `localStorage`, applicato all'interfaccia, al canvas React Flow e all'editor Monaco (`vs-dark`).

### 4.23 Demo preinstallate e Academy estesa (v2.0)

**5 progetti dimostrativi preinstallati** (`demo_list`, `workspace_create_demo`), accessibili dalla schermata iniziale e creati in una cartella vuota con dati dichiaratamente sintetici: `ecommerce-eks`, `fintech-dr`, `legacy-modernization`, `observability-sre`, `event-driven-pipeline`. **Academy estesa:** tutti i 12 percorsi includono lezioni pratiche con anti-pattern, riferimenti ufficiali e domande di autovalutazione (13 lezioni) più glossario esteso (8 termini).


## 5. Import del Pocket Runbook

Il Production Engineering Pocket Runbook v1.1.0 (PDF) è la base del Runbook Studio. Migrazione in due passi:

1. **Una tantum, fuori dall'app:** estrazione del PDF in un file YAML di procedure (`procedures: [...]`) conforme a §4.3, preservando fonti, licenza e stato di validazione originale. Mappatura: comandi "testati" → `lab-tested`, "verificati documentalmente" → `doc-verified`; RO → `read-only`, RW → `write`, operazioni potenzialmente distruttive → `destructive`; PROD → `environments` include `prod`.
2. **Nell'app:** comando *Importa procedure* che accetta YAML/JSON, valida ogni voce, scrive un file `runbook/<ID>.md` per procedura e produce un report (importate, saltate perché già esistenti, non valide con motivo). Non sovrascrive mai un file esistente.

Import da PDF dentro l'app: fuori scope. Il PDF non è un formato di scambio.

### 5.1 Import generalizzato (v0.3, esteso in v2.0)

Lo stesso comando (`documents_import`) importa procedure, termini, asset e rischi da YAML/JSON (`procedures:`, `terms:`, `assets:`, `risks:` o lista semplice), CSV (liste separate da `;`, interi per `probability`/`impact`, colonna `body`) e, dalla v2.0, anche da **Markdown (`.md`)**, **Word (`.docx`)** e **PDF (`.pdf`)** compilati secondo i template ufficiali scaricabili per ogni tipologia (`import_templates`, `import_template_save` nei formati `.md`, `.docx`, `.pdf`, `.yaml`, `.csv`). Nei formati documento ogni voce è delimitata da `=== STRATUM ENTRY ===` (con `--- BODY ---` per il corpo; tutto ciò che precede il primo marcatore sono istruzioni ignorate all'import); per `.md` singolo è supportato anche il frontmatter YAML `---`. I riferimenti possono puntare al workspace o ad altre righe dello stesso file; chiavi segrete scartate; file esistenti mai sovrascritti.

### 5.2 Export PDF (v0.2)

Dal Runbook si esporta la selezione corrente (filtri per dominio, ambiente, rischio, validazione, testo). Formati:

| Formato | Impaginazione |
|---|---|
| A5 tascabile | pagine A5, copertina, indice, una procedura per pagina nuova |
| Booklet A4 | le stesse pagine A5 imposte due per foglio A4 orizzontale, ordine a quartino, padding a multiplo di 4. Stampa fronte-retro sul lato corto, piega, pinzatura |
| A4 | stesso contenuto su A4 |

Ogni procedura stampa id, titolo, dominio, badge di rischio/validazione/categoria, ambienti, prerequisiti, rollback, versione con data, verifica, corpo, fonti. La copertina riporta titolo, numero di procedure, descrizione della selezione, data.

Composizione con Typst incorporato come libreria: nessun download, font inclusi (Libertinus Serif, DejaVu Sans Mono). Il Markdown viene convertito in Typst con tutto il testo come letterale stringa, così nessun carattere del contenuto può essere interpretato come codice Typst.

### 5.3 Export CSV dell'inventario (v0.3)

L'inventario completo si esporta in CSV con colonne fisse (tutti i campi di §4.3.1 più `body`). Il file reimportato in un workspace vuoto ricrea gli stessi asset.

## 6. Architettura software

| Componente | Scelta | Note |
|---|---|---|
| Shell desktop | Tauri 2 | build per OS/arch separate |
| Backend | Rust | parsing, validazione, indice, I/O file, gate di modalità |
| Frontend | React + TypeScript + Vite | |
| Stile | Tailwind CSS | shadcn/ui quando servono componenti complessi (v0.2+) |
| Markdown | react-markdown + remark-gfm | |
| DB | SQLite via rusqlite (bundled, FTS5) | solo indice |
| Diagrammi | React Flow + ELK.js | v0.4 |
| Editor | textarea Markdown + anteprima (v0.2); Monaco per YAML/HCL, incluso nel bundle | v0.5 |
| Analisi infrastruttura | serde_norway, gtmpl-ng (helm-functions), hcl-rs | v0.5, in-process |
| Export PDF | Typst 0.15 come libreria + typst-pdf | v0.2 |
| Test | cargo test, Vitest, Playwright | Playwright da v0.2 |
| CI | GitHub Actions | build matrix Windows/macOS/Linux |

Confine frontend/backend: il frontend non tocca mai il filesystem direttamente. Tutto passa da comandi Tauri tipizzati.

Comandi v0.1:

| Comando | Effetto |
|---|---|
| `workspace_create(path, name, kind, starter)` | crea cartella, manifest, `.gitignore`, contenuto starter opzionale |
| `workspace_open(path)` | valida manifest, ricostruisce indice, ricorda tra i recenti |
| `workspace_recent()` | lista workspace recenti |
| `workspace_status()` | workspace aperto + documenti non validi |
| `doc_list(kind)` | sommari dei documenti di un tipo |
| `doc_get(id)` | documento completo |
| `search(query, limit)` | risultati FTS con snippet |
| `procedures_import(path)` | import §5, restituisce report |
| `documents_import(path, kind)` | import §5.1 per procedure, termini, asset, rischi (v0.3, sostituisce `procedures_import`) |
| `inventory_export_csv(path)` | export §5.3 (v0.3) |
| `doc_validate(meta, body)` | errori di validazione, senza scrivere (v0.2) |
| `doc_save(request)` | crea o modifica secondo §4.6 (v0.2) |
| `architecture_review(meta)` | review contestuale backend su una vista validata (v0.4) |
| `architecture_compare(id)` | confronto TO-BE salvato con la sua baseline AS-IS (v0.4) |
| `runbook_export(request)` | PDF §5.2, composto fuori dal thread UI (v0.2) |
| `report_save(path, text)` | scrive un report Markdown (§4.3.3), solo `.md` (v0.6) |
| `infra_list()` | file di `infrastructure/` classificati e file vietati presenti (v0.5) |
| `infra_read(path)` | testo e revisione (v0.5) |
| `infra_save(request)` | crea o aggiorna secondo §4.7; errori come lista (v0.5) |
| `infra_analyze(path, overrides)` | analisi dell'unità che contiene il file, con buffer non salvati, fuori dal thread UI (v0.5) |
| `infra_templates()` / `infra_template_create(id, name)` | template inclusi e creazione dei file (v0.5) |
| `lab_list()` / `lab_doctor()` | laboratori inclusi; strumenti, demone Docker e cluster (v0.7) |
| `lab_stage(id, stage)` / `lab_verify(id, stage)` / `lab_run_all(id)` | esegue una fase, ne verifica i check senza applicare, test completo; log in streaming come evento `lab-log` (v0.7) |
| `lab_diagnose(id, index)` / `lab_shell_hint(id)` / `lab_delete_cluster()` | comando di diagnosi per indice, riga per il terminale dell'utente, eliminazione di `stratum-lab` (v0.7) |
| `discovery_connections()` / `discovery_connection_save(connection, token)` / `discovery_connection_delete(id)` | connessioni del workspace con presenza del token; salvataggio validato, token solo nel portachiavi; eliminazione con il token (v0.8) |
| `discovery_contexts()` | nomi dei contesti del kubeconfig dell'utente (v0.8) |
| `discovery_run(id)` / `discovery_snapshot(id)` | lettura in sola lettura e salvataggio del risultato sanitizzato; ultimo risultato salvato (v0.8) |

L'app non richiede Docker, Kubernetes, Node, Java o Terraform installati. Servono solo ai Lab e ai connettori: senza, Engineering Lab spiega cosa manca e il resto dell'app funziona.

## 7. Sicurezza

- Workspace `personal` e `company` separati: stesso workspace, stesso tipo, per sempre.
- Import e connettori sanitizzano: chiavi che contengono `password`, `passwd`, `token`, `secret`, `apikey`, `api_key`, `private_key`, `credential` vengono rimosse (a ogni livello di annidamento).
- File `*.tfstate`, `*.tfplan`, `.env` rifiutati dall'import e presenti nel `.gitignore` generato (da v0.5 anche `.terraform/`, `*.tfvars`, `*.tfvars.json`).
- Infrastructure Studio (v0.5): percorsi confinati in `infrastructure/` (niente `..`, niente link simbolici); state, plan, tfvars, `.env`, kubeconfig e chiavi (`.pem`, `.key`, `.p12`, `.pfx`, `.jks`) non si leggono né si scrivono e vengono segnalati se presenti; file fino a 2 MiB; salvataggio bloccato per segreti in chiaro (§4.7). Nessun comando esterno.
- Credenziali (v0.8) nel portachiavi OS, mai su file né nei log. Kubernetes usa il kubeconfig dell'utente senza copiarlo.
- Live Discovery (v0.8): comandi e richieste di sola lettura da allowlist, sanitizzazione per allowlist prima di qualsiasi salvataggio, HTTPS per i token, nessun redirect (§4.9). Audit in `audit/discovery-YYYY-MM.jsonl`.
- Backup (v1.0): stesse esclusioni del `.gitignore`, ripristino con controllo dei percorsi e dei checksum (§4.11).
- Hardening (v1.0): CSP con `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`; capability Tauri minime (dialog apri/salva, opener per i link esterni). I panic finiscono in `crash.log` nella cartella log dell'app con ora, versione, punto e messaggio, mai contenuti del workspace. Dipendenze controllate con `npm audit` e `cargo audit` in CI.
- Engineering Lab (v0.7): solo `kind`, `kubectl`, `docker`, con argomenti dalle definizioni incluse; kubeconfig e cluster dedicati su loopback, namespace forzato, manifest limitati (§4.8). Audit in `audit/lab-YYYY-MM.jsonl`.

## 8. Roadmap

| Versione | Contenuto | Criterio di uscita |
|---|---|---|
| **v0.1 Foundation** | App desktop, workspace, indice SQLite/FTS5, navigazione, ricerca, Academy (lettura), Runbook (lettura), import procedure YAML/JSON, contenuto starter | §9 |
| **v0.2 Runbook Studio** | Editor procedure e glossario, versioni, export PDF A5, booklet A4, A4 | §9.1 |
| **v0.3 Asset Inventory** | Censimento manuale, ownership, dipendenze, evidenze, rischi, import/export CSV | §9.2 |
| **v0.4 Architecture Studio** | Canvas C4, AS-IS/TO-BE, diff, ADR, review engine | §9.3 |
| **v0.5 Infrastructure Studio** | Editor K8s/Helm/Terraform, template EKS/Rancher | §9.4 |
| **v0.6 Product Governance** | Backlog, debito, rischi, RACI, prioritizzazione, onboarding 90 gg, report | §9.5 |
| **v0.7 Engineering Lab** | Lab riproducibili con test, incidenti simulati | §9.6 |
| **v0.8 Live Discovery** | Connettori read-only Kubernetes e SonarQube, Quality & Reliability | §9.7 |
| **v0.9 Connettori** | AWS/EKS, Rancher, PostgreSQL, MongoDB, RabbitMQ in sola lettura | §9.8 |
| **v1.0 Production Release** | Hardening, installer, backup workspace, CI su 3 OS, documentazione | §9.9 |
| **v1.1 Command Studio** | Assessment per la nuova specifica, Command Studio, export PDF A4 2-up | §9.10 |
| **v1.2 Architecture Studio** | Palette, relazioni tipizzate, blast radius, snapshot e promozione, confronto dei rischi, undo/redo, minimap, export SVG/PNG | §9.11 |
| **v1.3 Runbook Library** | Libreria universale, alberi decisionali, tipologie e approvazione, export Markdown/HTML | §9.12 |
| v1.4 e successive | Vedi [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) | |

## 9. Criteri di accettazione v0.1

1. L'app si avvia senza workspace e propone *Crea* / *Apri* / recenti.
2. *Crea* con contenuto starter produce: manifest, `.gitignore` con `.stratum/`, 12 percorsi Academy, almeno una lezione, almeno una procedura.
3. Riaprendo l'app, il workspace recente è nella lista.
4. Academy: lista percorsi in ordine 01–12, lezioni per percorso, lezione renderizzata con fonti e data di verifica.
5. Runbook: lista procedure con filtri per rischio, validazione, dominio; scheda con badge dei tre assi, prerequisiti, rollback, fonti; blocchi di codice copiabili.
6. Ricerca globale (Ctrl+K) su titolo, tag, corpo; diacritici ignorati; risultato apre il documento.
7. Import YAML: le voci valide diventano file, le esistenti non vengono toccate, le non valide compaiono nel report con motivo.
8. Documenti non validi nel workspace sono elencati senza bloccare gli altri.
9. Cancellare `.stratum/` e riaprire ricostruisce tutto.
10. Aree v0.2+ visibili in navigazione come roadmap, non cliccabili come funzioni.
11. `cargo test` e `npm test` verdi.

## 9.1 Criteri di accettazione v0.2

1. *Nuova procedura* propone il prossimo id libero; la procedura salvata compare nel Runbook come `0.1.0`.
2. L'editor mostra gli errori di validazione mentre si scrive e non salva finché ce ne sono (es. `destructive` senza rollback, `prod-verified` senza data).
3. *Modifica* con scelta correzione/integrazione/revisione aggiorna `version` e `history`; la scheda mostra le versioni.
4. Un file modificato fuori dall'app dopo l'apertura non viene sovrascritto.
5. Campi del frontmatter non gestiti dall'editor sopravvivono al salvataggio.
6. Termini del glossario creabili e modificabili.
7. Export della selezione filtrata in A5, booklet A4 e A4; il booklet stampato fronte-retro e piegato dà le pagine in ordine.
8. `cargo test` e `npm test` verdi.

## 9.2 Criteri di accettazione v0.3

1. Asset e rischi si creano e si modificano dall'editor; l'editor è guidato da uno schema per kind (procedure, termini, asset, rischi).
2. Le dipendenze si scelgono da un elenco degli asset esistenti; un riferimento a un asset inesistente blocca il salvataggio.
3. La scheda di un asset mostra: dipende da, usato da, impatto transitivo se non disponibile (con distanza), rischi collegati; ogni voce porta all'asset o al rischio.
4. Cruscotto: asset censiti, da verificare, senza team, database/storage critici senza restore test, rischi aperti; conteggio per tipo.
5. Filtri per tipo, criticità, evidenza, team, testo.
6. Registro rischi ordinato per punteggio, matrice 5×5 dei rischi aperti, chiusi nascosti per default.
7. Import CSV/YAML di asset e rischi con report; export CSV dell'inventario reimportabile.
8. Con 50+ asset la navigazione delle dipendenze resta immediata.
9. `cargo test` e `npm test` verdi.

## 9.3 Criteri di accettazione v0.4

1. Architecture Studio e Decisioni sono accessibili dalla navigazione principale. Le release successive restano roadmap.
2. Nodi e relazioni si creano e modificano dal canvas e dai moduli; il layout automatico ELK e le posizioni si salvano nei file Markdown.
3. La copia TO-BE conserva gli id locali e la baseline AS-IS; il confronto rileva differenze semantiche e ignora modifiche al solo layout.
4. Collegamenti all'inventario e ADR navigabili. Riferimenti errati o di kind errato impediscono il salvataggio e vengono isolati al caricamento con propagazione.
5. La review della demo distingue sviluppo e produzione critica; provenienza e informazioni mancanti sono esplicite.
6. Bozze protette dall'abbandono accidentale; un file modificato esternamente non viene sovrascritto.
7. Ricostruire l'indice conserva viste, proposte e ADR. `cargo test`, `npm test` e build verdi; test desktop Windows con IPC Tauri e file reali.

## 9.4 Criteri di accettazione v0.5

1. Infrastructure Studio è nella navigazione principale; elenca i file di `infrastructure/` per tipo e unità e segnala, senza aprirli, state, plan, tfvars, env e chiavi presenti.
2. Editor Monaco con evidenziazione YAML/HCL, funzionante offline; i rilievi compaiono come marcatori e un clic porta alla riga.
3. Un chart Helm si renderizza localmente con i values, anche non salvati; errori di template con file e riga; il risultato è analizzato come Kubernetes.
4. Kubernetes: un Service che non seleziona nessun pod, un'immagine `latest` e un container senza readiness probe sono segnalati alla riga giusta.
5. Terraform: tabella dei blocchi e grafo delle dipendenze; vincoli di versione, backend e configurazioni esposte segnalati.
6. I quattro template (Kubernetes, Helm, EKS, Fleet) creano file nuovi senza sovrascrivere e passano l'analisi senza avvisi.
7. Un segreto in chiaro blocca il salvataggio; un file modificato esternamente non viene sovrascritto; nessun comando esterno eseguito.
8. `cargo test`, `npm test`, build e test desktop Windows verdi.

## 9.5 Criteri di accettazione v0.6

1. Product Governance è nella navigazione principale con Backlog, Roadmap, Debito tecnico, RACI, Onboarding 90 giorni e Report.
2. Un item di backlog si crea dall'editor. Il calcolo pesato, RICE e WSJF e il quadrante impatto/sforzo si aggiornano mentre si scrive, con formula e valori.
3. L'elenco si ordina per modello. Le escalation stanno in cima a prescindere dal punteggio; gli item senza dati sono dichiarati tali.
4. Asset, rischi e ADR collegati sono validati come riferimenti tipizzati e navigabili. Il contesto operativo mostra criticità e rischio massimi.
5. Roadmap Adesso/Prossimo/Più avanti/Non pianificati e registro del debito tecnico con costo del rinvio.
6. La matrice RACI rifiuta attività senza Responsible o con più di un Accountable e mostra la matrice persone × attività.
7. Un piano 90 giorni creato dal modello mostra giorno corrente, fase, avanzamento e ritardi. Spuntare un'attività aggiorna il file senza sovrascrivere modifiche esterne.
8. Il report periodico per management e team tecnici è generato dal workspace e salvato in Markdown in `reports/`. I file di `reports/` e `infrastructure/` non sono documenti.
9. `cargo test`, `npm test`, build e test desktop Windows verdi.

## 9.6 Criteri di accettazione v0.7

1. Engineering Lab è nella navigazione principale e mostra lo stato di kind, kubectl, Docker e del cluster, con le azioni da fare se qualcosa manca.
2. Il laboratorio HTTP 503 si esegue fase per fase su kind reale: ambiente sano (200), incidente (503, endpoint vuoti), diagnosi in sola lettura con i passi di RUN-K8S-023, *Verifica la mia correzione* che fallisce prima della correzione, soluzione (200).
3. Il laboratorio OOMKilled supera il test automatico: un container terminato per `OOMKilled`, poi rollout completo con il batch da 160 MB. Rimanda a RUN-K8S-024.
4. Il backend rifiuta laboratori sconosciuti, indici di diagnosi fuori elenco, manifest fuori whitelist, flag di contesto/namespace e cluster non locali.
5. Ogni comando è nell'audit del workspace, senza il percorso del kubeconfig.
6. `cargo test`, `npm test`, build e test desktop Windows verdi, laboratori compresi.

## 9.7 Criteri di accettazione v0.8

1. Live Discovery e Quality & Reliability sono nella navigazione principale.
2. Una connessione Kubernetes su un contesto scelto legge un cluster kind reale: workload, Service, Ingress e rilievi di configurazione. Il risultato salvato, l'audit e l'inventario non contengono valori di Secret, ConfigMap, variabili d'ambiente, argomenti o annotazioni presenti nel cluster.
3. L'audit contiene solo comandi `kubectl config get-contexts`, `version` e `get`; Secret e ConfigMap non vengono mai richiesti.
4. L'import crea asset nuovi con evidenza rilevata e aggiorna un asset scritto a mano senza cambiarne owner e criticità. Una seconda lettura mostra gli asset invariati e segnala quelli non più rilevati senza eliminarli.
5. Una connessione SonarQube con token nel portachiavi legge Quality Gate e metriche; il token non compare in workspace, risultato o audit; HTTP verso host non locali è rifiutato; eliminare la connessione rimuove il token.
6. La vista Quality & Reliability mette insieme criticità, Quality Gate, vulnerabilità, rilievi live e rischi, e apre l'asset.
7. `cargo test`, `npm test`, build e test desktop Windows verdi.

## 9.8 Criteri di accettazione v0.9

1. Live Discovery offre connessioni PostgreSQL, MongoDB, RabbitMQ, Rancher e AWS oltre a Kubernetes e SonarQube.
2. PostgreSQL, MongoDB (replica set) e RabbitMQ reali, in container, vengono letti con un utente di monitoraggio; i rilievi compaiono; l'import crea asset rilevati con `source_ref`. La sessione PostgreSQL rifiuta le scritture.
3. Password e token non compaiono in `connections.yaml`, risultati, audit o inventario; eliminare una connessione rimuove la credenziale dal portachiavi.
4. Credenziali in chiaro verso host remoti (TLS disattivato, opzioni che saltano la verifica del certificato, credenziali nella connection string) sono rifiutate.
5. Rancher: elenco completo o errore; pagine altrove non seguite. AWS: solo operazioni in allowlist; letture parziali dichiarate per ambito; errori ridotti al codice; senza CLI la lettura fallisce senza salvare.
6. Due elementi con lo stesso nome in account diversi hanno id diversi; un id già di un altro asset rilevato è un conflitto, mai un merge.
7. `cargo test`, `npm test`, build e test desktop Windows verdi.

## 9.9 Criteri di accettazione v1.0

1. Il backup di un workspace contiene documenti, infrastruttura, discovery e audit; non contiene indice, `.git/`, state, plan, tfvars, `.terraform/`, `.env`. Il ripristino in una cartella nuova riapre il workspace con lo stesso tipo e i documenti ricercabili.
2. Archivi con percorsi fuori cartella, file non dichiarati, checksum errati o file esclusi sono rifiutati senza scrivere nulla.
3. Il ripristino non scrive mai in una cartella non vuota; il backup non scrive dentro il workspace.
4. `npm run tauri build` produce gli installer Windows (NSIS per utente, senza privilegi di amministratore, e MSI).
5. CI: test, clippy e build su Windows, macOS e Linux; `npm audit` e `cargo audit`. Release: installer per i 3 OS da tag, firmati quando i segreti di firma sono configurati.
6. `cargo test`, `npm test`, build e test desktop Windows verdi.

## 9.10 Criteri di accettazione v1.1

1. Da una scheda asset, *Comandi operativi* apre Command Studio con le tecnologie dell'asset preselezionate e i parametri presi dai suoi fatti, con l'origine di ciascuno.
2. I comandi resi in Bash e PowerShell non permettono a un valore di diventare sintassi di shell; nessun comando contiene credenziali.
3. Un parametro mancante è visibile come segnaposto; gli script esportati si fermano prima del primo comando; i comandi che modificano chiedono conferma; in produzione compare un avviso.
4. Il catalogo incluso è valido (parametri noti, rollback per le modifiche, riferimenti ufficiali) e copre Kubernetes, Helm, PostgreSQL, MongoDB, RabbitMQ, AWS, Docker, Redis, Terraform.
5. L'export runbook offre A4 2-up: fogli A4 orizzontali con due pagine A5 in ordine di lettura, distinto dal booklet.
6. `cargo test`, `npm test`, build e test desktop verdi.

## 9.11 Criteri di accettazione v1.2

1. Dalla palette si aggiungono componenti con proprietà tipizzate; valori non validi o proprietà sconosciute sono rifiutati.
2. Le relazioni hanno tipo, protocollo, porta, autenticazione, cifratura e criticità; un collegamento non cifrato di dati è un rilievo.
3. Il blast radius di un elemento elenca i dipendenti transitivi con la distanza, escludendo monitoraggio, backup e deployment.
4. Uno snapshot non si modifica né si crea a mano; una proposta si promuove solo con date di implementazione e verifica, ADR accettato e conferma; la promozione congela lo stato precedente e sposta le alternative sorelle.
5. Il confronto mostra differenze, rischi introdotti e mitigati e un overlay accessibile.
6. Annulla/ripeti e minimappa nell'editor; export SVG e PNG del documento salvato.
7. `cargo test`, `npm test`, build e test desktop verdi.

## 9.12 Criteri di accettazione v1.3

1. In un workspace vuoto la libreria universale è consultabile, filtrabile e in sola lettura.
2. Ogni runbook della libreria ha le sezioni e i campi obbligatori; il caricamento fallisce altrimenti (test).
3. Un albero decisionale si percorre con note, si torna indietro, si copia il percorso; un albero con cicli, passi irraggiungibili o comandi sconosciuti è rifiutato.
4. La copia nel workspace produce un runbook di progetto in bozza con `derived_from`; la libreria resta invariata.
5. Le regole di approvazione e tipologia sono applicate al salvataggio.
6. Export HTML autonomo senza script, Markdown e PDF di runbook della libreria e del workspace insieme.
7. `cargo test`, `npm test`, build e test desktop verdi.

## 9.13 Criteri di accettazione v1.4

1. Una strategia si crea dall'editor con obiettivi, frequenza, retention e protezione; i valori incompatibili (metodo di un'altra tecnologia, intervallo del log su un dump) sono rifiutati.
2. La valutazione mostra RPO teorico, storage, 3-2-1 e rilievi; una strategia senza report è *non verificata*.
3. Il laboratorio esegue davvero backup e restore su container per pg_dump, PITR e mongodump con oplog, verifica integrità e misura RPO e RTO da timestamp; non lascia container né volumi.
4. Il report è generato, non modificabile, e diventa obsoleto se la strategia cambia.
5. Il confronto affianca le strategie dello stesso sistema o tecnologia.
6. `cargo test`, `npm test`, build e test desktop verdi, laboratori compresi.

## 9.14 Criteri di accettazione v1.5

1. Da una vista con applicazioni e database si generano manifest Kubernetes, un chart Helm e un Compose; due generazioni identiche producono gli stessi byte.
2. Nessun valore segreto nei file; credenziali come riferimenti o variabili obbligatorie; i valori ipotizzati e i prerequisiti sono elencati.
3. La validazione statica gira sull'anteprima; il chart si renderizza; `docker compose config` passa sul Compose generato.
4. Un file modificato a mano dopo la generazione è un conflitto e si sovrascrive solo scegliendolo.
5. Compose, YAML Kubernetes, chart Helm e plan JSON si importano in bozze AS-IS valide con provenienza, senza segreti e senza copiare la fonte.
6. `cargo test`, `npm test`, build e test desktop verdi.

## 9.15 Criteri di accettazione v1.6

1. Dal tab *Validation Lab* di Architecture Studio si scelgono scenario del catalogo, elemento avviabile della vista, durata del guasto e soglie; input fuori intervallo e scenari sconosciuti sono rifiutati sia dal form sia dal backend.
2. Il laboratorio avvia la vista in un progetto Docker Compose isolato (`internal: true`, solo `edge` su `127.0.0.1`), inietta il guasto, misura disponibilità, recupero e latenza dall'esterno e rimuove container, reti e volumi alla fine.
3. Il confronto TO-BE vs baseline AS-IS esegue lo stesso scenario sullo stesso elemento in sequenza e mostra le differenze misurate (es. 1 vs 2 repliche su `instance-loss`).
4. Il report `VLR-NNN` è generato, immutabile, include limiti di livello 4 e comandi nell'audit `vlab`, e risulta obsoleto dopo una modifica alla vista.
5. `cargo test`, `npm test`, build e test desktop verdi, laboratorio reale compreso.

## 9.16 Criteri di accettazione v1.7

1. Migration Studio crea e salva `MIG-NNN`, calcola durata, rollback mancanti, Go/No-Go e evidenze incrociate dal workspace, aggiornando le spunte dal vivo.
2. Observability Studio crea `SLO-NNN`, calcola error budget e politiche multi-window burn-rate, mostra la copertura Golden Signals per asset e genera YAML Prometheus e OpenTelemetry.
3. Production Readiness Review (`PRR-NNN`) in Product Governance sintetizza evidenze automatiche del workspace accanto alla checklist dei 6 pilastri e blocca il verdetto finché esistono controlli bloccanti.
4. Export Builder e `runbook_export` producono `.docx` validi offline e Document Bundle `.zip` sanitizzati con `manifest.json` e conteggio esatto delle redazioni (IP, host interni, email, account AWS, segreti, percorsi).
5. `cargo test`, `npm test`, build e test desktop verdi.

## 9.17 Criteri di accettazione v2.0

1. Dalla schermata iniziale sono disponibili tutti i 5 progetti dimostrativi; ciascuno si crea e si apre con zero documenti non validi.
2. Tutti i 12 percorsi Academy contengono almeno una lezione valida e il glossario copre i concetti chiave SRE/DR/architetturali.
3. Il selettore tema (`Chiaro` / `Scuro` / `Sistema`) applica e persiste il Dark Mode anche dopo il ricaricamento.
4. Environment Doctor verifica gli 8 strumenti CLI, il demone Docker e le 5 immagini dei laboratori.
5. I connettori Prometheus e Grafana leggono in sola lettura senza salvare segreti, producono rilievi e rispettano HTTPS/loopback e audit.
6. `cargo test`, `npm test`, build e test desktop verdi.

## 10. Fuori scope dichiarato

- Modifica di sistemi remoti, in qualsiasi release fino a decisione esplicita.
- Sincronizzazione cloud del workspace (Git è il meccanismo).
- Multi-utente.
- AI integrata (valutazione dopo v1.0, solo provider locale o esplicito).

## 11. Domande aperte

- Perimetro effettivo del ruolo (TPO vs Production/Platform Engineer): condiziona priorità v0.3–v0.6.
- RabbitMQ in produzione: da confermare.
- Stack CI/CD aziendale (Jenkins, GitHub Actions, Argo CD, Fleet): da censire.
- Licenza del Pocket Runbook e dei contenuti derivati.
- Build firmate: la pipeline di release è pronta ma richiede i certificati (Authenticode, Apple Developer ID) come segreti del repository; macOS e Linux sono verificati solo dalla CI, non su macchine reali.
- AWS in v0.9 è verificato su JSON reali dei comandi e sull'assenza della CLI, non contro un account: la prima lettura vera va fatta con un profilo `ReadOnlyAccess`. Rancher è verificato su un'API simulata, non su un server Rancher.
- SLO e incidenti in Quality & Reliability: fonti da scegliere (Prometheus, Datadog, PagerDuty…).
- Laboratori Docker Compose e K3d (Rancher) e scenari successivi (Helm, MongoDB, PostgreSQL PITR, RabbitMQ): stesso formato `lab.yaml`, da estendere con nuovi tipi di passo solo quando servono.
- Pesi e soglie del modello pesato (v0.6 fissi: 0,35/0,40/0,25, soglie 2 e 1): renderli configurabili per workspace quando ci saranno dati reali da calibrare.

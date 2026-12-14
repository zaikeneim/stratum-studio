// Product Governance (SPEC §4.3.3): prioritisation, roadmap, RACI, onboarding and the periodic report.
// Pure functions over document summaries; the backend validates and stores the documents.
import type { Summary } from "../types";
import { dashboard, isOpenRisk, riskLevel, riskScore } from "./inventory";

export type Model = "weighted" | "rice" | "wsjf";
export type Level = "alta" | "media" | "bassa";

export const MODEL_LABEL: Record<Model, string> = { weighted: "Pesato tecnico", rice: "RICE", wsjf: "WSJF" };
export const BACKLOG_TYPE_LABEL: Record<string, string> = {
  feature: "Funzionalità", "tech-debt": "Debito tecnico", reliability: "Affidabilità", security: "Sicurezza",
  upgrade: "Aggiornamento", ops: "Operatività", discovery: "Analisi / spike",
};
export const BACKLOG_STATUS_LABEL: Record<string, string> = { idea: "Idea", ready: "Pronto", "in-progress": "In corso", done: "Completato", dropped: "Abbandonato" };
export const HORIZON_LABEL: Record<string, string> = { now: "Adesso", next: "Prossimo", later: "Più avanti" };
export const ESCALATION_LABEL: Record<string, string> = { incident: "Incidente critico", regulatory: "Obbligo normativo", vulnerability: "Vulnerabilità urgente" };

/**
 * Weights of the technical score. Fixed in v0.6 and shown next to every score,
 * so the reasoning stays explicit and checkable.
 */
export const WEIGHTS = { impact: 0.35, risk_reduction: 0.4, urgency: 0.25 } as const;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round = (x: number) => Math.round(x * 100) / 100;
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export interface Score {
  value: number;
  /** How the value was computed, in words and numbers. */
  formula: string;
}

/** Score of an item under a model; `null` when an input is missing. */
export function score(meta: Summary["meta"], model: Model): Score | null {
  if (model === "weighted") {
    const [i, r, u, e] = ["impact", "risk_reduction", "urgency", "effort"].map((k) => num(meta[k]));
    if (i === null || r === null || u === null || e === null) return null;
    const value = round((WEIGHTS.impact * i + WEIGHTS.risk_reduction * r + WEIGHTS.urgency * u) / e);
    return { value, formula: `(0,35×${i} impatto + 0,40×${r} rischio + 0,25×${u} urgenza) / ${e} sforzo` };
  }
  if (model === "rice") {
    const [reach, impact, confidence, effort] = ["rice_reach", "rice_impact", "rice_confidence", "rice_effort"].map((k) => num(meta[k]));
    if (reach === null || impact === null || confidence === null || effort === null) return null;
    return { value: round((reach * impact * confidence) / 100 / effort), formula: `${reach} reach × ${impact} impatto × ${confidence}% confidenza / ${effort} mesi persona` };
  }
  const [v, t, r, s] = ["wsjf_value", "wsjf_time", "wsjf_risk", "wsjf_size"].map((k) => num(meta[k]));
  if (v === null || t === null || r === null || s === null) return null;
  return { value: round((v + t + r) / s), formula: `(${v} valore + ${t} criticità temporale + ${r} riduzione rischio) / ${s} dimensione` };
}

/** Level of the technical score: the only model with absolute thresholds. */
export function weightedLevel(value: number): Level {
  return value >= 2 ? "alta" : value >= 1 ? "media" : "bassa";
}

export type Quadrant = "quick-win" | "strategic" | "fill-in" | "rethink";
export const QUADRANT_LABEL: Record<Quadrant, string> = { "quick-win": "Quick win", strategic: "Progetto strategico", "fill-in": "Riempitivo", rethink: "Da ripensare" };

/** Impact/effort matrix from the 1–10 technical inputs. */
export function quadrant(meta: Summary["meta"]): Quadrant | null {
  const i = num(meta.impact);
  const e = num(meta.effort);
  if (i === null || e === null) return null;
  return i >= 6 ? (e <= 5 ? "quick-win" : "strategic") : e <= 5 ? "fill-in" : "rethink";
}

export const isOpenItem = (s: Summary) => s.meta.status !== "done" && s.meta.status !== "dropped";

export interface Context {
  /** Highest criticality among linked assets. */
  criticality: string | null;
  /** Highest score among linked open risks. */
  riskScore: number | null;
}

const CRITICALITY = ["low", "medium", "high", "critical"];

/** Operational context of an item from the inventory and risk register it links to. */
export function context(item: Summary, assets: Summary[], risks: Summary[]): Context {
  const linkedAssets = assets.filter((a) => ids(item.meta.assets).includes(a.id));
  const linkedRisks = risks.filter((r) => ids(item.meta.risks).includes(r.id) && isOpenRisk(r));
  const crit = linkedAssets.map((a) => CRITICALITY.indexOf(String(a.meta.criticality))).reduce((a, b) => Math.max(a, b), -1);
  const risk = linkedRisks.map((r) => riskScore(r.meta)).reduce((a, b) => Math.max(a, b), 0);
  return { criticality: crit >= 0 ? CRITICALITY[crit] : null, riskScore: risk || null };
}

export interface Ranked {
  item: Summary;
  score: Score | null;
  escalated: boolean;
}

/**
 * Open items in priority order: escalations first whatever their score, then by
 * score under `model`, then items not yet scored. Ties keep id order.
 */
export function rank(items: Summary[], model: Model): Ranked[] {
  return items
    .filter(isOpenItem)
    .map((item) => ({ item, score: score(item.meta, model), escalated: typeof item.meta.escalation === "string" }))
    .sort(
      (a, b) =>
        Number(b.escalated) - Number(a.escalated) ||
        Number(b.score !== null) - Number(a.score !== null) ||
        (b.score?.value ?? 0) - (a.score?.value ?? 0) ||
        a.item.id.localeCompare(b.item.id),
    );
}

/** Open items per roadmap horizon, in priority order; unplanned ones apart. */
export function roadmap(items: Summary[], model: Model): Record<"now" | "next" | "later" | "unplanned", Ranked[]> {
  const ranked = rank(items, model);
  const of = (h: string | undefined) => ranked.filter((r) => (r.item.meta.horizon as string | undefined) === h);
  return { now: of("now"), next: of("next"), later: of("later"), unplanned: of(undefined) };
}

// ---- RACI ------------------------------------------------------------------

export interface RaciRow {
  activity: string;
  responsible: string;
  accountable: string;
  consulted?: string;
  informed?: string;
}

export const raciRows = (meta: Summary["meta"]): RaciRow[] => (Array.isArray(meta.activities) ? (meta.activities as RaciRow[]) : []);

const people = (s: string | undefined) => (s ?? "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);

/** People × activities matrix: each cell holds the letters of that person's roles. */
export function raciMatrix(rows: RaciRow[]): { people: string[]; cells: string[][] } {
  const roles = (r: RaciRow): [string, string][] => [
    ...people(r.responsible).map((p): [string, string] => [p, "R"]),
    ...people(r.accountable).map((p): [string, string] => [p, "A"]),
    ...people(r.consulted).map((p): [string, string] => [p, "C"]),
    ...people(r.informed).map((p): [string, string] => [p, "I"]),
  ];
  const all = [...new Set(rows.flatMap((r) => roles(r).map(([p]) => p)))];
  const cells = rows.map((r) => all.map((p) => roles(r).filter(([x]) => x === p).map(([, l]) => l).join("")));
  return { people: all, cells };
}

// ---- Onboarding --------------------------------------------------------------

export interface Task {
  phase: number;
  task: string;
  deliverable?: string;
  done?: boolean;
}

export const PHASES = [
  { phase: 1, days: "1–30", title: "Discovery & Assessment" },
  { phase: 2, days: "31–60", title: "Stabilizzazione & Prioritizzazione" },
  { phase: 3, days: "61–90", title: "Evoluzione & Governance" },
] as const;

export const planTasks = (meta: Summary["meta"]): Task[] => (Array.isArray(meta.tasks) ? (meta.tasks as Task[]) : []);

const dayNumber = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000);

export interface PlanProgress {
  /** 1-based day of the plan; ≤ 0 before the start, > 90 after the end. */
  day: number;
  /** Phase the calendar is in, 1–3, or null outside the 90 days. */
  currentPhase: number | null;
  phases: { phase: number; done: number; total: number; late: number }[];
}

/** Calendar position and completion; tasks of a phase already over count as late. */
export function planProgress(meta: Summary["meta"], today: string): PlanProgress {
  const start = typeof meta.start_date === "string" ? meta.start_date : today;
  const day = dayNumber(today) - dayNumber(start) + 1;
  const currentPhase = day >= 1 && day <= 90 ? Math.ceil(day / 30) : null;
  const tasks = planTasks(meta);
  return {
    day,
    currentPhase,
    phases: PHASES.map(({ phase }) => {
      const mine = tasks.filter((t) => t.phase === phase);
      const over = day > phase * 30;
      return { phase, done: mine.filter((t) => t.done).length, total: mine.length, late: over ? mine.filter((t) => !t.done).length : 0 };
    }),
  };
}

/** Initial content of a new 90-day plan: the deliverables of the role, to adapt. */
export const ONBOARDING_TEMPLATE: { tasks: Task[]; body: string } = {
  tasks: [
    { phase: 1, task: "Incontrare stakeholder di prodotto, sviluppo, DevOps, DBA e sicurezza", deliverable: "Mappa degli stakeholder" },
    { phase: 1, task: "Censire servizi, database, code e cluster con owner e criticità", deliverable: "Inventario" },
    { phase: 1, task: "Ricostruire l'architettura attuale", deliverable: "Architettura AS-IS" },
    { phase: 1, task: "Raccogliere incidenti ricorrenti, pipeline e documentazione esistente", deliverable: "Registro dei rischi" },
    { phase: 2, task: "Verificare backup e restore test dei dati critici", deliverable: "Evidenze di restore" },
    { phase: 2, task: "Valutare il debito tecnico e i Quality Gate", deliverable: "Backlog tecnico" },
    { phase: 2, task: "Scrivere o aggiornare le procedure più usate", deliverable: "Runbook" },
    { phase: 2, task: "Concordare le priorità e i quick win", deliverable: "Roadmap" },
    { phase: 3, task: "Proporre l'evoluzione architetturale con alternative", deliverable: "Architettura TO-BE e ADR" },
    { phase: 3, task: "Definire SLO e indicatori di affidabilità", deliverable: "KPI" },
    { phase: 3, task: "Pianificare migrazioni e aggiornamenti", deliverable: "Piano evolutivo" },
    { phase: 3, task: "Chiarire il mandato del ruolo e le responsabilità", deliverable: "Matrice RACI" },
  ],
  body: `## Obiettivo

Chiarire il perimetro del ruolo e lasciare, entro 90 giorni, inventario, priorità e piano evolutivo condivisi.

## Domande da porre

**Sviluppatori**: quali parti del sistema temete di toccare? Dove si perde più tempo tra commit e produzione?

**DevOps / piattaforma**: come si rilascia e come si torna indietro? Quali allarmi vengono ignorati?

**Sistemisti / DBA**: quando è stato fatto l'ultimo restore riuscito? Cosa succede se cade un nodo o una zona?

**Sicurezza**: dove stanno i segreti e chi li ruota? Quali vulnerabilità sono note e accettate?

**Prodotto**: quali impegni verso i clienti dipendono dall'infrastruttura? Quali richieste aspettano da mesi?

**Management**: cosa deve cambiare entro sei mesi perché questo ruolo sia considerato un successo? Quali decisioni spettano a me?

## Note
`,
};

// ---- Report ------------------------------------------------------------------

export type Audience = "management" | "technical";

export interface ReportInput {
  workspace: string;
  today: string;
  days: number;
  audience: Audience;
  backlog: Summary[];
  risks: Summary[];
  assets: Summary[];
  adrs: Summary[];
  plans: Summary[];
  invalidDocuments: number;
}

const addDays = (iso: string, n: number) => new Date((dayNumber(iso) + n) * 86_400_000).toISOString().slice(0, 10);
const cell = (s: unknown) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const bullets = (lines: string[], empty: string) => (lines.length ? lines.map((l) => `- ${l}`).join("\n") : `_${empty}_`);

/** Markdown report of the workspace state for a period ending today (SPEC §9.5). */
export function buildReport(r: ReportInput): string {
  const from = addDays(r.today, -(r.days - 1));
  const inPeriod = (d: unknown) => typeof d === "string" && d >= from && d <= r.today;
  const tech = r.audience === "technical";
  const open = r.backlog.filter(isOpenItem);
  const ranked = rank(r.backlog, "weighted");
  const done = r.backlog.filter((b) => b.meta.status === "done" && inPeriod(b.meta.closed_at));
  const escalated = ranked.filter((x) => x.escalated);
  const openRisks = r.risks.filter(isOpenRisk).sort((a, b) => riskScore(b.meta) - riskScore(a.meta) || a.id.localeCompare(b.id));
  const highRisks = openRisks.filter((x) => riskLevel(riskScore(x.meta)) === "alto");
  const overdueReviews = openRisks.filter((x) => typeof x.meta.review_date === "string" && x.meta.review_date < r.today);
  const decided = r.adrs.filter((a) => inPeriod(a.meta.date));
  const proposed = r.adrs.filter((a) => a.meta.status === "proposed");
  const debt = open.filter((b) => b.meta.item_type === "tech-debt");
  const inv = dashboard(r.assets, r.risks);
  const name = (s: Summary) => `${s.title} (${s.id})`;

  const out: string[] = [
    `# Report ${tech ? "tecnico" : "per il management"} — ${r.workspace}`,
    "",
    `Periodo: ${from} → ${r.today} (${r.days} giorni). Generato da Stratum Studio dai file del workspace: riflette quanto dichiarato e le evidenze registrate, non lo stato dei sistemi.`,
    "",
    "## Sintesi",
    "",
    bullets(
      [
        `Backlog aperto: ${open.length} (in corso ${open.filter((b) => b.meta.status === "in-progress").length}, pronti ${open.filter((b) => b.meta.status === "ready").length})`,
        `Completati nel periodo: ${done.length}`,
        `Escalation aperte: ${escalated.length}`,
        `Rischi aperti: ${openRisks.length}, di cui alti ${highRisks.length}`,
        `Decisioni registrate nel periodo: ${decided.length}; in attesa di decisione: ${proposed.length}`,
        ...(tech ? [`Asset da verificare: ${inv.toVerify} su ${inv.total}; senza team: ${inv.withoutOwner}`, `Debito tecnico aperto: ${debt.length}`] : []),
      ],
      "",
    ),
    "",
  ];

  if (escalated.length) {
    out.push("## Escalation", "", bullets(escalated.map((x) => `**${ESCALATION_LABEL[String(x.item.meta.escalation)]}** — ${name(x.item)}: ${cell(x.item.meta.escalation_note)}`), ""), "");
  }

  const top = ranked.filter((x) => x.score).slice(0, tech ? 10 : 5);
  out.push("## Priorità", "", `Modello pesato tecnico: (0,35 impatto + 0,40 riduzione del rischio + 0,25 urgenza) / sforzo, scale 1–10. Le escalation precedono il punteggio.`, "");
  if (top.length) {
    out.push("| # | Item | Tipo | Stato | Punteggio | Priorità |", "|---|---|---|---|---|---|");
    top.forEach((x, i) =>
      out.push(`| ${i + 1} | ${cell(name(x.item))} | ${BACKLOG_TYPE_LABEL[String(x.item.meta.item_type)] ?? ""} | ${BACKLOG_STATUS_LABEL[String(x.item.meta.status)] ?? ""} | ${x.score!.value.toFixed(2)} | ${weightedLevel(x.score!.value)} |`),
    );
  } else {
    out.push("_Nessun item valutato con il modello pesato._");
  }
  const unscored = ranked.filter((x) => !x.score).length;
  if (unscored) out.push("", `${unscored} item aperti senza valutazione.`);
  out.push("");

  const map = roadmap(r.backlog, "weighted");
  out.push("## Roadmap", "");
  for (const h of ["now", "next", "later"] as const) {
    out.push(`**${HORIZON_LABEL[h]}**`, "", bullets(map[h].map((x) => x.item.title), "nessun item"), "");
  }

  out.push("## Completati nel periodo", "", bullets(done.map((b) => `${name(b)} — ${b.meta.closed_at}`), "nessuno"), "");

  out.push("## Rischi", "", bullets((tech ? openRisks : highRisks).map((x) => `${name(x)}: punteggio ${riskScore(x.meta)}${x.meta.owner ? `, responsabile ${x.meta.owner}` : ", senza responsabile"}`), tech ? "nessun rischio aperto" : "nessun rischio alto aperto"), "");
  if (tech && overdueReviews.length) out.push("Revisione scaduta: " + overdueReviews.map((x) => `${x.id} (${x.meta.review_date})`).join(", "), "");

  out.push("## Decisioni", "", bullets([...decided.map((a) => `${name(a)} — ${a.meta.status}, ${a.meta.date}`), ...proposed.filter((a) => !decided.includes(a)).map((a) => `${name(a)} — da decidere`)], "nessuna"), "");

  if (tech) {
    out.push("## Debito tecnico", "", bullets(debt.map((b) => `${name(b)}${b.meta.interest ? `: ${cell(b.meta.interest)}` : ""}`), "nessun debito registrato"), "");
    out.push(
      "## Inventario",
      "",
      bullets(
        [
          `${inv.total} asset censiti, ${inv.toVerify} da verificare, ${inv.withoutOwner} senza team`,
          ...(inv.untestedBackups.length ? [`Dati critici senza restore test: ${inv.untestedBackups.join(", ")}`] : []),
          ...(r.invalidDocuments ? [`${r.invalidDocuments} documenti non validi esclusi dal workspace`] : []),
        ],
        "",
      ),
      "",
    );
  }

  if (r.plans.length) {
    out.push("## Onboarding 90 giorni", "");
    for (const p of r.plans) {
      const pr = planProgress(p.meta, r.today);
      const where = pr.day < 1 ? `inizia il ${p.meta.start_date}` : pr.day > 90 ? "concluso" : `giorno ${pr.day} di 90, fase ${pr.currentPhase}`;
      out.push(`**${p.title}** — ${where}`, "", bullets(pr.phases.map((f) => `Fase ${f.phase} (${PHASES[f.phase - 1].days}): ${f.done}/${f.total} completate${f.late ? `, ${f.late} in ritardo` : ""}`), ""), "");
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

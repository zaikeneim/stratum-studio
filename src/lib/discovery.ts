// Live Discovery (SPEC §4.9): types mirroring src-tauri/src/discovery.rs, and the pure logic that
// turns a sanitised snapshot into inventory changes and a quality view. Nothing here talks to a system.

import type { Meta, Summary } from "../types";

export interface Connection {
  id: string;
  type: "kubernetes" | "sonarqube";
  label?: string;
  context?: string;
  cluster?: string;
  environment?: string;
  namespaces?: string[];
  url?: string;
  projects?: string[];
}
export interface ConnectionView extends Connection {
  /** SonarQube: a token is stored in the OS keychain. */
  token: boolean;
}
export interface Lint {
  file: string;
  severity: "critical" | "error" | "warning" | "info";
  rule: string;
  message: string;
}
export interface Workload {
  kind: string;
  namespace: string;
  name: string;
  images: string[];
  replicas: number | null;
  ready: number | null;
  services: string[];
  service_types: string[];
  hosts: string[];
  labels: Record<string, string>;
}
export interface KubeSnapshot {
  type: "kubernetes";
  connection: string;
  context: string;
  cluster: string;
  environment: string;
  taken_at: string;
  server_version: string;
  namespaces: string[];
  workloads: Workload[];
  services: number;
  ingresses: number;
  findings: Lint[];
}
export interface Project {
  key: string;
  name: string;
  gate: "OK" | "ERROR" | "WARN" | "NONE" | string;
  coverage: number | null;
  bugs: number | null;
  vulnerabilities: number | null;
  code_smells: number | null;
  hotspots: number | null;
  debt_minutes: number | null;
  ncloc: number | null;
}
export interface SonarSnapshot {
  type: "sonarqube";
  connection: string;
  url: string;
  taken_at: string;
  server_version: string;
  projects: Project[];
  errors: string[];
}
export type Snapshot = KubeSnapshot | SonarSnapshot;

// ---- Kubernetes → inventory ------------------------------------------------------

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Stable identity of a workload across runs and connections: cluster, namespace, kind, name. */
export const sourceRef = (cluster: string, w: Pick<Workload, "namespace" | "kind" | "name">) => `k8s:${cluster}/${w.namespace}/${w.kind}/${w.name}`;

export const proposedId = (cluster: string, w: Workload) => `k8s-${slug(cluster)}-${slug(w.namespace)}-${slug(w.name)}`.slice(0, 90).replace(/-+$/, "");

const TYPE_HINTS: [RegExp, string][] = [
  [/(^|\/)(postgres|postgresql|mysql|mariadb|mongo|mongodb|cockroach|cassandra|elasticsearch|opensearch|clickhouse|percona)[:@/-]?/i, "database"],
  [/(^|\/)(rabbitmq|kafka|nats|activemq|artemis|pulsar|redpanda)[:@/-]?/i, "queue"],
  [/(^|\/)(redis|valkey|memcached|dragonfly|keydb)[:@/-]?/i, "cache"],
  [/(^|\/)(haproxy|envoy|traefik|kong|ingress-nginx|controller)[:@/-]?/i, "gateway"],
];

/** Asset type from the first recognisable image; a guess the user confirms on import. */
export function guessType(images: string[]): string {
  for (const image of images) for (const [re, type] of TYPE_HINTS) if (re.test(image)) return type;
  return "service";
}

/** Tag of the main image, `@sha256:…` shortened, `latest` when unpinned. */
export function imageVersion(image: string | undefined): string {
  if (!image) return "";
  const [path, digest] = image.split("@");
  if (digest) return `@${digest.replace("sha256:", "").slice(0, 12)}`;
  const last = path.split("/").pop() ?? path;
  return last.includes(":") ? last.split(":").pop()! : "latest";
}

/** Reached from outside the cluster: Ingress host, LoadBalancer or NodePort. An estimate. */
export const exposure = (w: Workload) => (w.hosts.length > 0 || w.service_types.some((t) => t === "LoadBalancer" || t === "NodePort") ? "public" : "internal");

/** Fields the connector owns on an asset; everything else (owner, criticality, SLO…) stays the user's. */
export function detectedFields(snap: KubeSnapshot, w: Workload, today: string): Record<string, unknown> {
  return {
    evidence: "detected",
    evidence_date: today,
    version: imageVersion(w.images[0]),
    cluster: snap.cluster,
    namespace: w.namespace,
    source_ref: sourceRef(snap.cluster, w),
  };
}

export function describe(snap: KubeSnapshot, w: Workload): string {
  const lines = [
    `Rilevato da Live Discovery sul cluster ${snap.cluster} (contesto ${snap.context}, Kubernetes ${snap.server_version || "?"}).`,
    "",
    `- ${w.kind} ${w.namespace}/${w.name}${w.replicas !== null ? `, repliche ${w.ready ?? 0}/${w.replicas}` : ""}`,
    `- Immagini: ${w.images.join(", ") || "nessuna"}`,
  ];
  if (w.services.length) lines.push(`- Service: ${w.services.join(", ")} (${w.service_types.join(", ")})`);
  if (w.hosts.length) lines.push(`- Host Ingress: ${w.hosts.join(", ")}`);
  lines.push("", "Tipo, criticità ed esposizione sono stime iniziali: da confermare con il team.");
  return lines.join("\n");
}

/** A new asset for a workload that the inventory does not know. */
export function newAsset(snap: KubeSnapshot, w: Workload, today: string, criticality: string): { meta: Meta; body: string } {
  const meta: Meta = {
    id: proposedId(snap.cluster, w),
    kind: "asset",
    title: w.name,
    asset_type: guessType(w.images),
    criticality,
    lifecycle: "active",
    environments: [snap.environment],
    exposure: exposure(w),
    ...detectedFields(snap, w, today),
  };
  return { meta, body: describe(snap, w) };
}

/** An existing asset updated with what was detected; user-owned fields are never overwritten. */
export function mergeAsset(existing: Meta, snap: KubeSnapshot, w: Workload, today: string): Meta {
  const envs = new Set([...((existing.environments as string[] | undefined) ?? []), snap.environment]);
  return {
    ...existing,
    ...detectedFields(snap, w, today),
    environments: [...envs],
    exposure: existing.exposure ?? exposure(w),
    lifecycle: existing.lifecycle ?? "active",
  };
}

const WATCHED = ["version", "cluster", "namespace", "evidence", "environments", "source_ref"] as const;

/** What a merge would change, ignoring the evidence date. */
export function changes(before: Meta, after: Meta): string[] {
  return WATCHED.filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)).map((k) => `${k}: ${fmt(before[k])} → ${fmt(after[k])}`);
}
const fmt = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") : String(v));

export interface PlanRow {
  ref: string;
  workload: Workload;
  status: "new" | "changed" | "unchanged";
  /** Asset that will be updated (matched by `source_ref`, else by id). */
  asset: Summary | null;
  changes: string[];
}

export interface ImportPlan {
  rows: PlanRow[];
  /** Assets imported from this cluster and namespaces that the last run did not see. */
  missing: Summary[];
}

export function plan(snap: KubeSnapshot, assets: Summary[], today: string): ImportPlan {
  const byRef = new Map(assets.filter((a) => typeof a.meta.source_ref === "string").map((a) => [a.meta.source_ref as string, a]));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const rows: PlanRow[] = snap.workloads.map((w) => {
    const ref = sourceRef(snap.cluster, w);
    const asset = byRef.get(ref) ?? byId.get(proposedId(snap.cluster, w)) ?? null;
    if (!asset) return { ref, workload: w, status: "new", asset: null, changes: [] };
    const diff = changes(asset.meta, mergeAsset(asset.meta, snap, w, today));
    return { ref, workload: w, status: diff.length ? "changed" : "unchanged", asset, changes: diff };
  });
  const seen = new Set(rows.map((r) => r.ref));
  const prefix = `k8s:${snap.cluster}/`;
  const missing = assets.filter((a) => {
    const ref = a.meta.source_ref;
    if (typeof ref !== "string" || !ref.startsWith(prefix) || seen.has(ref)) return false;
    return snap.namespaces.includes(ref.slice(prefix.length).split("/")[0]);
  });
  return { rows, missing };
}

/** Findings of one workload, by severity. */
export function findingsOf(snap: KubeSnapshot, w: Pick<Workload, "namespace" | "kind" | "name">): Lint[] {
  return snap.findings.filter((f) => f.file === `${w.namespace}/${w.kind}/${w.name}`);
}

// ---- SonarQube → inventory -------------------------------------------------------

export const GATE_LABEL: Record<string, string> = { OK: "Superato", ERROR: "Non superato", WARN: "Avviso", NONE: "Non analizzato" };

/** Quality fields of an asset from a project; the link itself is `sonar_project`. */
export function qualityFields(p: Project, today: string): Record<string, unknown> {
  return {
    sonar_project: p.key,
    quality_gate: GATE_LABEL[p.gate] ?? p.gate,
    ...(p.coverage !== null ? { coverage: `${p.coverage}%` } : {}),
    quality_checked_at: today,
  };
}

export const debtDays = (minutes: number | null) => (minutes === null ? null : Math.round((minutes / 480) * 10) / 10);

// ---- Quality & Reliability --------------------------------------------------------

const CRIT_WEIGHT: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };

export interface QualityRow {
  asset: Summary;
  criticality: string;
  project: Project | null;
  /** Live findings (error/critical, warning) of the workload the asset was imported from. */
  liveErrors: number;
  liveWarnings: number;
  maxRisk: number;
  /** Why the row needs attention, most serious first. */
  reasons: string[];
  attention: number;
}

/**
 * One row per asset, ordered by attention: criticality × (failed gate, vulnerabilities, live
 * errors and warnings, high risks). The weights are a reading order, not a priority score.
 */
export function qualityRows(assets: Summary[], risks: Summary[], snapshots: Snapshot[]): QualityRow[] {
  const projects = new Map<string, Project>();
  const kube: KubeSnapshot[] = [];
  for (const s of snapshots) {
    if (s.type === "sonarqube") for (const p of s.projects) projects.set(p.key, p);
    else kube.push(s);
  }
  return assets
    .map((asset) => {
      const m = asset.meta;
      const project = typeof m.sonar_project === "string" ? (projects.get(m.sonar_project) ?? null) : null;
      let liveErrors = 0;
      let liveWarnings = 0;
      const ref = typeof m.source_ref === "string" ? m.source_ref : "";
      for (const snap of kube) {
        const prefix = `k8s:${snap.cluster}/`;
        if (!ref.startsWith(prefix)) continue;
        const [namespace, kind, name] = ref.slice(prefix.length).split("/");
        for (const f of findingsOf(snap, { namespace, kind, name })) {
          if (f.severity === "error" || f.severity === "critical") liveErrors++;
          else if (f.severity === "warning") liveWarnings++;
        }
      }
      const maxRisk = Math.max(0, ...risks.filter((r) => r.meta.status !== "closed" && ((r.meta.assets as string[] | undefined) ?? []).includes(asset.id)).map((r) => Number(r.meta.probability) * Number(r.meta.impact)));
      const reasons: string[] = [];
      let points = 0;
      if (project?.gate === "ERROR") (points += 3), reasons.push("Quality Gate non superato");
      if ((project?.vulnerabilities ?? 0) > 0) (points += 2), reasons.push(`${project!.vulnerabilities} vulnerabilità`);
      if (liveErrors > 0) (points += 2), reasons.push(`${liveErrors} errori di configurazione live`);
      if (maxRisk >= 15) (points += 2), reasons.push(`rischio aperto ${maxRisk}`);
      if (liveWarnings > 0) (points += 1), reasons.push(`${liveWarnings} avvisi live`);
      if (project && project.coverage !== null && project.coverage < 60) (points += 1), reasons.push(`coverage ${project.coverage}%`);
      const criticality = String(m.criticality ?? "medium");
      return { asset, criticality, project, liveErrors, liveWarnings, maxRisk, reasons, attention: points * (CRIT_WEIGHT[criticality] ?? 2) };
    })
    .sort((a, b) => b.attention - a.attention || (CRIT_WEIGHT[b.criticality] ?? 0) - (CRIT_WEIGHT[a.criticality] ?? 0) || a.asset.title.localeCompare(b.asset.title));
}

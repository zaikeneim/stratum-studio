// Live Discovery (SPEC §4.9): types mirroring src-tauri/src/discovery.rs, and the pure logic that
// turns a sanitised snapshot into inventory changes and a quality view. Nothing here talks to a system.

import type { Meta, Summary } from "../types";

export interface Connection {
  id: string;
  type: "kubernetes" | "sonarqube" | "postgresql" | "mongodb" | "rabbitmq" | "rancher" | "aws" | "prometheus" | "grafana";
  label?: string;
  context?: string;
  cluster?: string;
  environment?: string;
  namespaces?: string[];
  url?: string;
  projects?: string[];
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  tls?: "verify" | "disable" | "";
  uri?: string;
  profile?: string;
  regions?: string[];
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
export interface PgSnapshot {
  type: "postgresql";
  connection: string;
  environment: string;
  server: string;
  taken_at: string;
  version: string;
  version_num: number;
  in_recovery: boolean;
  databases: { name: string; size_bytes: number | null }[];
  settings: [string, string][];
  replicas: [string, string][];
  extensions: [string, string][];
  connections: number;
  findings: Lint[];
}
export interface MongoSnapshot {
  type: "mongodb";
  connection: string;
  environment: string;
  hosts: string;
  taken_at: string;
  version: string;
  topology: "standalone" | "replica-set" | "sharded";
  replica_set: string | null;
  members: { name: string; state: string; health: boolean }[];
  shards: string[];
  voters: number | null;
  databases: [string, number][];
  gaps: string[];
  findings: Lint[];
}
export interface RabbitSnapshot {
  type: "rabbitmq";
  connection: string;
  environment: string;
  url: string;
  taken_at: string;
  version: string;
  cluster_name: string;
  nodes: [string, boolean][];
  alarms: string[];
  queues: { vhost: string; name: string; queue_type: string; messages: number; consumers: number; durable: boolean; dead_letter: boolean }[];
  findings: Lint[];
}
export interface RancherSnapshot {
  type: "rancher";
  connection: string;
  environment: string;
  url: string;
  host: string;
  taken_at: string;
  version: string;
  clusters: { id: string; name: string; state: string; provider: string; version: string; nodes: number | null; projects: number }[];
  findings: Lint[];
}
export interface AwsSnapshot {
  type: "aws";
  connection: string;
  environment: string;
  account: string;
  profile: string;
  regions: string[];
  taken_at: string;
  eks: { region: string; name: string; version: string; status: string; public_endpoint: boolean; public_cidrs: string[]; private_endpoint: boolean; logging: string[]; nodegroups: { name: string; instance_types: string[]; min: number; max: number; desired: number; version: string }[] }[];
  rds: { region: string; id: string; engine: string; engine_version: string; class: string; multi_az: boolean; public: boolean; encrypted: boolean; backup_days: number; deletion_protection: boolean }[];
  vpcs: { region: string; id: string; cidr: string; default: boolean; name: string }[];
  errors: string[];
  /** `region/service` (eks, rds, vpc) read in full. */
  complete: string[];
  findings: Lint[];
}
export interface PrometheusSnapshot {
  type: "prometheus";
  connection: string;
  environment: string;
  url: string;
  host: string;
  taken_at: string;
  version: string;
  targets: { job: string; instance: string; health: string; last_error: string }[];
  rules_count: number;
  firing_alerts: { name: string; severity: string; state: string; service: string }[];
  findings: Lint[];
}
export interface GrafanaSnapshot {
  type: "grafana";
  connection: string;
  environment: string;
  url: string;
  host: string;
  taken_at: string;
  version: string;
  database: string;
  datasources: { name: string; ds_type: string; access: string; is_default: boolean; url_host: string; plain_http_remote: boolean }[];
  dashboards: { uid: string; title: string; folder: string; tags: string[] }[];
  alert_rules_count: number | null;
  findings: Lint[];
}
export type Snapshot = KubeSnapshot | SonarSnapshot | PgSnapshot | MongoSnapshot | RabbitSnapshot | RancherSnapshot | AwsSnapshot | PrometheusSnapshot | GrafanaSnapshot;
/** Snapshots that describe infrastructure items (SonarQube describes code quality instead). */
export type InventorySnapshot = Exclude<Snapshot, SonarSnapshot>;

export const CONNECTION_LABEL: Record<Connection["type"], string> = {
  kubernetes: "Kubernetes",
  sonarqube: "SonarQube",
  postgresql: "PostgreSQL",
  mongodb: "MongoDB",
  rabbitmq: "RabbitMQ",
  rancher: "Rancher",
  aws: "AWS",
  prometheus: "Prometheus",
  grafana: "Grafana",
};

// ---- Snapshot → inventory items ---------------------------------------------------

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const idFrom = (...parts: string[]) => parts.map(slug).filter(Boolean).join("-").slice(0, 90).replace(/-+$/, "");

/** One thing found by a connector that can become (or update) an inventory asset. */
export interface Item {
  /** Stable identity across runs, stored as the asset's `source_ref`. */
  ref: string;
  proposedId: string;
  title: string;
  /** What it is and where, e.g. "Deployment · shop" or "RDS · eu-west-1". */
  label: string;
  asset_type: string;
  version: string;
  /** Estimate, used only when the asset has none. */
  exposure: "public" | "internal" | null;
  /** Infrastructure fields the connector owns (cluster, namespace, aws_account, region). */
  fields: Record<string, string>;
  details: string[];
  description: string;
  findings: Lint[];
}

/** Stable identity of a workload across runs and connections: cluster, namespace, kind, name. */
export const sourceRef = (cluster: string, w: Pick<Workload, "namespace" | "kind" | "name">) => `k8s:${cluster}/${w.namespace}/${w.kind}/${w.name}`;

export const proposedId = (cluster: string, w: Pick<Workload, "namespace" | "name">) => idFrom("k8s", cluster, w.namespace, w.name);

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

const bytes = (n: number | null) => (n === null ? "?" : n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GiB` : `${Math.round(n / (1 << 20))} MiB`);
const byFile = (findings: Lint[], file: string) => findings.filter((f) => f.file === file);
const hostOf = (url: string) => url.split("://")[1]?.split("/")[0] ?? url;
const ESTIMATE = "Tipo, criticità ed esposizione sono stime iniziali: da confermare con il team.";

function kubeItems(s: KubeSnapshot): Item[] {
  return s.workloads.map((w) => ({
    ref: sourceRef(s.cluster, w),
    proposedId: proposedId(s.cluster, w),
    title: w.name,
    label: `${w.kind} · ${w.namespace}`,
    asset_type: guessType(w.images),
    version: imageVersion(w.images[0]),
    exposure: exposure(w),
    fields: { cluster: s.cluster, namespace: w.namespace },
    details: [w.images.join(", "), w.replicas === null ? "" : `repliche ${w.ready ?? 0}/${w.replicas}`].filter(Boolean),
    description: [
      `Rilevato da Live Discovery sul cluster ${s.cluster} (contesto ${s.context}, Kubernetes ${s.server_version || "?"}).`,
      "",
      `- ${w.kind} ${w.namespace}/${w.name}${w.replicas !== null ? `, repliche ${w.ready ?? 0}/${w.replicas}` : ""}`,
      `- Immagini: ${w.images.join(", ") || "nessuna"}`,
      ...(w.services.length ? [`- Service: ${w.services.join(", ")} (${w.service_types.join(", ")})`] : []),
      ...(w.hosts.length ? [`- Host Ingress: ${w.hosts.join(", ")}`] : []),
      "",
      ESTIMATE,
    ].join("\n"),
    findings: byFile(s.findings, `${w.namespace}/${w.kind}/${w.name}`),
  }));
}

function pgItems(s: PgSnapshot): Item[] {
  const version = `${Math.floor(s.version_num / 10000)}.${s.version_num % 10000}`;
  const role = s.in_recovery ? "replica" : "primario";
  return [{
    ref: `pg:${s.server}`,
    proposedId: idFrom("pg", s.server.replace(":5432", "")),
    title: `PostgreSQL ${s.server}`,
    label: `PostgreSQL · ${role}`,
    asset_type: "database",
    version,
    exposure: null,
    fields: {},
    details: [`${s.databases.length} database`, `${s.replicas.length} repliche`, `${s.connections} connessioni`],
    description: [
      `Rilevato da Live Discovery su ${s.server} (PostgreSQL ${version}, ${role}).`,
      "",
      `- Database: ${s.databases.map((d) => `${d.name} (${bytes(d.size_bytes)})`).join(", ") || "nessuno"}`,
      `- Repliche in streaming: ${s.replicas.map(([n, st]) => `${n || "?"} ${st}`).join(", ") || "nessuna"}`,
      `- Estensioni: ${s.extensions.map(([n, v]) => `${n} ${v}`).join(", ") || "nessuna"}`,
      "",
      ESTIMATE,
    ].join("\n"),
    findings: s.findings,
  }];
}

function mongoItems(s: MongoSnapshot): Item[] {
  const name = s.replica_set ?? s.hosts;
  return [{
    ref: `mongo:${s.hosts}`,
    proposedId: idFrom("mongo", s.hosts.split(",")[0], s.replica_set ?? ""),
    title: `MongoDB ${name}`,
    label: `MongoDB · ${s.topology}`,
    asset_type: "database",
    version: s.version,
    exposure: null,
    fields: {},
    details: [`${s.members.length || 1} membri`, `${s.databases.length} database`],
    description: [
      `Rilevato da Live Discovery su ${s.hosts} (MongoDB ${s.version}, ${s.topology}).`,
      "",
      ...(s.members.length ? [`- Membri: ${s.members.map((m) => `${m.name} ${m.state}`).join(", ")}`] : []),
      ...(s.shards.length ? [`- Shard: ${s.shards.join(", ")}`] : []),
      ...(s.voters !== null ? [`- Membri votanti: ${s.voters}`] : []),
      ...(s.gaps.length ? [`- Non letto: ${s.gaps.join("; ")}`] : []),
      `- Database: ${s.databases.map(([n, b]) => `${n} (${bytes(b)})`).join(", ") || "nessuno"}`,
      "",
      ESTIMATE,
    ].join("\n"),
    findings: s.findings,
  }];
}

function rabbitItems(s: RabbitSnapshot): Item[] {
  const host = hostOf(s.url);
  const backlog = s.queues.reduce((n, q) => n + q.messages, 0);
  return [{
    ref: `rabbitmq:${host}`,
    proposedId: idFrom("rabbitmq", host),
    title: `RabbitMQ ${s.cluster_name || host}`,
    label: `RabbitMQ · ${s.nodes.length} nodi`,
    asset_type: "queue",
    version: s.version,
    exposure: null,
    fields: {},
    details: [`${s.queues.length} code`, `${backlog} messaggi`],
    description: [
      `Rilevato da Live Discovery su ${host} (RabbitMQ ${s.version}, cluster ${s.cluster_name}).`,
      "",
      `- Nodi: ${s.nodes.map(([n, r]) => `${n}${r ? "" : " (fermo)"}`).join(", ")}`,
      `- Code: ${s.queues.length} (${s.queues.filter((q) => q.queue_type === "quorum").length} quorum), ${backlog} messaggi in attesa`,
      "",
      ESTIMATE,
    ].join("\n"),
    findings: s.findings,
  }];
}

function rancherItems(s: RancherSnapshot): Item[] {
  return s.clusters.map((c) => ({
    ref: `rancher:${s.host}/${c.id}`,
    proposedId: idFrom("rancher", s.host.split(":")[0], c.name),
    title: c.name,
    label: `Cluster Rancher · ${c.provider || "?"}`,
    asset_type: "cluster",
    version: c.version,
    exposure: null,
    fields: { cluster: c.name },
    details: [c.state, `${c.nodes ?? "?"} nodi`, `${c.projects} progetti`],
    description: [`Rilevato da Live Discovery su Rancher ${s.version} (${s.host}).`, "", `- Provider: ${c.provider || "?"}, stato ${c.state}`, `- Kubernetes ${c.version}, ${c.nodes ?? "?"} nodi, ${c.projects} progetti`, "", ESTIMATE].join("\n"),
    findings: byFile(s.findings, c.name),
  }));
}

function awsItems(s: AwsSnapshot): Item[] {
  const base = (region: string) => ({ aws_account: s.account, region });
  const eks: Item[] = s.eks.map((c) => ({
    ref: `aws:${s.account}/${c.region}/eks/${c.name}`,
    proposedId: idFrom("aws", s.account, c.region, "eks", c.name),
    title: c.name,
    label: `EKS · ${c.region}`,
    asset_type: "cluster",
    version: c.version,
    exposure: c.public_endpoint ? "public" : "internal",
    fields: { ...base(c.region), cluster: c.name },
    details: [c.status, c.nodegroups.map((n) => `${n.name} ${n.instance_types.join("/")} ${n.min}-${n.max}`).join(", ")].filter(Boolean),
    description: [`Rilevato da Live Discovery nell'account ${s.account}, regione ${c.region}.`, "", `- EKS ${c.version}, stato ${c.status}, endpoint ${c.public_endpoint ? "pubblico" : "privato"}`, `- Node group: ${c.nodegroups.map((n) => `${n.name} (${n.instance_types.join(", ")}, ${n.min}–${n.max})`).join("; ") || "nessuno gestito"}`, "", ESTIMATE].join("\n"),
    findings: byFile(s.findings, `${c.region}/eks/${c.name}`),
  }));
  const rds: Item[] = s.rds.map((d) => ({
    ref: `aws:${s.account}/${d.region}/rds/${d.id}`,
    proposedId: idFrom("aws", s.account, d.region, "rds", d.id),
    title: d.id,
    label: `RDS ${d.engine} · ${d.region}`,
    asset_type: "database",
    version: `${d.engine} ${d.engine_version}`,
    exposure: d.public ? "public" : "internal",
    fields: base(d.region),
    details: [d.class, d.multi_az ? "Multi-AZ" : "Single-AZ", `backup ${d.backup_days} g`],
    description: [`Rilevato da Live Discovery nell'account ${s.account}, regione ${d.region}.`, "", `- RDS ${d.engine} ${d.engine_version}, ${d.class}, ${d.multi_az ? "Multi-AZ" : "Single-AZ"}`, `- Cifratura ${d.encrypted ? "sì" : "no"}, backup ${d.backup_days} giorni, deletion protection ${d.deletion_protection ? "sì" : "no"}`, "", ESTIMATE].join("\n"),
    findings: byFile(s.findings, `${d.region}/rds/${d.id}`),
  }));
  const vpcs: Item[] = s.vpcs.map((v) => ({
    ref: `aws:${s.account}/${v.region}/vpc/${v.id}`,
    proposedId: idFrom("aws", s.account, v.region, "vpc", v.id),
    title: v.name || v.id,
    label: `VPC · ${v.region}${v.default ? " · default" : ""}`,
    asset_type: "network",
    version: "",
    exposure: null,
    fields: base(v.region),
    details: [v.cidr, v.id],
    description: [`Rilevato da Live Discovery nell'account ${s.account}, regione ${v.region}.`, "", `- VPC ${v.id}, CIDR ${v.cidr}${v.default ? ", VPC di default" : ""}`, "", ESTIMATE].join("\n"),
    findings: byFile(s.findings, `${v.region}/vpc/${v.id}`),
  }));
  return [...eks, ...rds, ...vpcs];
}

function prometheusItems(s: PrometheusSnapshot): Item[] {
  const jobs = [...new Set(s.targets.map((t) => t.job).filter(Boolean))];
  return [
    {
      ref: `prometheus:${s.host}`,
      proposedId: idFrom("prometheus", s.host.split(":")[0]),
      title: `Prometheus (${s.host})`,
      label: `Prometheus ${s.version || "?"}`,
      asset_type: "service",
      version: s.version,
      exposure: null,
      fields: {},
      details: [`${s.targets.length} target`, `${s.rules_count} regole`, `${s.firing_alerts.length} alert attivi`],
      description: [`Rilevato da Live Discovery su Prometheus ${s.version} (${s.host}).`, "", `- Target attivi: ${s.targets.length} (job: ${jobs.join(", ") || "nessuno"})`, `- Regole: ${s.rules_count}, alert firing: ${s.firing_alerts.length}`, "", ESTIMATE].join("\n"),
      findings: s.findings,
    },
  ];
}

function grafanaItems(s: GrafanaSnapshot): Item[] {
  return [
    {
      ref: `grafana:${s.host}`,
      proposedId: idFrom("grafana", s.host.split(":")[0]),
      title: `Grafana (${s.host})`,
      label: `Grafana ${s.version || "?"}`,
      asset_type: "service",
      version: s.version,
      exposure: null,
      fields: {},
      details: [`${s.datasources.length} datasource`, `${s.dashboards.length} dashboard`, ...(s.alert_rules_count !== null ? [`${s.alert_rules_count} alert`] : [])],
      description: [`Rilevato da Live Discovery su Grafana ${s.version} (${s.host}).`, "", `- Datasource: ${s.datasources.map((d) => `${d.name} (${d.ds_type})`).join(", ") || "nessuna"}`, `- Dashboard: ${s.dashboards.length}`, "", ESTIMATE].join("\n"),
      findings: s.findings,
    },
  ];
}

/** Items of a snapshot and the ref prefixes it covers (to spot assets no longer detected). */
export function itemsOf(s: InventorySnapshot): { items: Item[]; scopes: string[] } {
  switch (s.type) {
    case "kubernetes": return { items: kubeItems(s), scopes: s.namespaces.map((ns) => `k8s:${s.cluster}/${ns}/`) };
    case "postgresql": return { items: pgItems(s), scopes: [] };
    case "mongodb": return { items: mongoItems(s), scopes: [] };
    case "rabbitmq": return { items: rabbitItems(s), scopes: [] };
    case "rancher": return { items: rancherItems(s), scopes: [`rancher:${s.host}/`] };
    // Only what was read in full can tell that something is gone.
    case "aws": return { items: awsItems(s), scopes: s.complete.map((c) => `aws:${s.account}/${c}/`) };
    case "prometheus": return { items: prometheusItems(s), scopes: [] };
    case "grafana": return { items: grafanaItems(s), scopes: [] };
  }
}

/** Fields the connector owns on an asset; everything else (owner, criticality, SLO…) stays the user's. */
export function detectedFields(item: Item, today: string): Record<string, unknown> {
  return { evidence: "detected", evidence_date: today, ...(item.version ? { version: item.version } : {}), ...item.fields, source_ref: item.ref };
}

/** A new asset for an item the inventory does not know. */
export function newAsset(item: Item, environment: string, today: string, criticality: string): { meta: Meta; body: string } {
  const meta: Meta = {
    id: item.proposedId,
    kind: "asset",
    title: item.title,
    asset_type: item.asset_type,
    criticality,
    lifecycle: "active",
    environments: [environment],
    ...(item.exposure ? { exposure: item.exposure } : {}),
    ...detectedFields(item, today),
  };
  return { meta, body: item.description };
}

/** An existing asset updated with what was detected; user-owned fields are never overwritten. */
export function mergeAsset(existing: Meta, item: Item, environment: string, today: string): Meta {
  const envs = new Set([...((existing.environments as string[] | undefined) ?? []), environment]);
  const merged: Meta = { ...existing, ...detectedFields(item, today), environments: [...envs], lifecycle: existing.lifecycle ?? "active" };
  if (existing.exposure === undefined && item.exposure) merged.exposure = item.exposure;
  return merged;
}

const WATCHED = ["version", "cluster", "namespace", "aws_account", "region", "evidence", "environments", "source_ref"] as const;

/** What a merge would change, ignoring the evidence date. */
export function changes(before: Meta, after: Meta): string[] {
  return WATCHED.filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)).map((k) => `${k}: ${fmt(before[k])} → ${fmt(after[k])}`);
}
const fmt = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : Array.isArray(v) ? v.join(", ") : String(v));

export interface PlanRow {
  item: Item;
  /** `conflict`: the proposed id belongs to an asset that is something else; it needs an explicit link. */
  status: "new" | "changed" | "unchanged" | "conflict";
  /** Asset that will be updated (matched by `source_ref`, else by an id with no other source), or the one in conflict. */
  asset: Summary | null;
  changes: string[];
}

export interface ImportPlan {
  rows: PlanRow[];
  /** Assets imported from the same scope that the last run did not see. */
  missing: Summary[];
}

export function plan(snap: InventorySnapshot, assets: Summary[], today: string): ImportPlan {
  const { items, scopes } = itemsOf(snap);
  const byRef = new Map(assets.filter((a) => typeof a.meta.source_ref === "string").map((a) => [a.meta.source_ref as string, a]));
  const byId = new Map(assets.map((a) => [a.id, a]));
  const proposed = new Map<string, string>();
  const rows: PlanRow[] = items.map((item) => {
    const linked = byRef.get(item.ref);
    const sameId = byId.get(item.proposedId);
    // Never take over an asset detected as something else, nor give two items the same new id.
    const clash = !linked && ((sameId && typeof sameId.meta.source_ref === "string" && sameId.meta.source_ref !== item.ref) || (proposed.get(item.proposedId) ?? item.ref) !== item.ref);
    if (!linked) proposed.set(item.proposedId, proposed.get(item.proposedId) ?? item.ref);
    if (clash) return { item, status: "conflict", asset: sameId ?? null, changes: [`id ${item.proposedId} già usato da ${sameId ? `${sameId.id} (${String(sameId.meta.source_ref)})` : "un altro elemento di questa lettura"}`] };
    const asset = linked ?? sameId ?? null;
    if (!asset) return { item, status: "new", asset: null, changes: [] };
    const diff = changes(asset.meta, mergeAsset(asset.meta, item, snap.environment, today));
    return { item, status: diff.length ? "changed" : "unchanged", asset, changes: diff };
  });
  const seen = new Set(items.map((i) => i.ref));
  const missing = assets.filter((a) => {
    const ref = a.meta.source_ref;
    return typeof ref === "string" && !seen.has(ref) && scopes.some((p) => ref.startsWith(p));
  });
  return { rows, missing };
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
  const live = new Map<string, Lint[]>();
  for (const s of snapshots) {
    if (s.type === "sonarqube") for (const p of s.projects) projects.set(p.key, p);
    else for (const item of itemsOf(s).items) live.set(item.ref, item.findings);
  }
  return assets
    .map((asset) => {
      const m = asset.meta;
      const project = typeof m.sonar_project === "string" ? (projects.get(m.sonar_project) ?? null) : null;
      const found = live.get(typeof m.source_ref === "string" ? m.source_ref : "") ?? [];
      const liveErrors = found.filter((f) => f.severity === "error" || f.severity === "critical").length;
      const liveWarnings = found.filter((f) => f.severity === "warning").length;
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

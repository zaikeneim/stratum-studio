import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import {
  CONNECTION_LABEL,
  GATE_LABEL,
  debtDays,
  mergeAsset,
  newAsset,
  plan,
  qualityFields,
  type Connection,
  type ConnectionView,
  type InventorySnapshot,
  type Lint,
  type Snapshot,
  type SonarSnapshot,
} from "../lib/discovery";
import { CRITICALITY_LABEL, localToday } from "../lib/editor";
import type { Meta, Status, Summary } from "../types";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const primary = "rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";
const input = "w-full rounded border border-stone-300 px-2 py-1.5 text-sm";
const ENVIRONMENTS = ["lab", "dev", "staging", "prod"];
const STATUS_LABEL = { new: "Nuovo", changed: "Da aggiornare", unchanged: "Invariato", conflict: "Conflitto di id" } as const;
/** Name of the secret kept in the keychain, for the types that need one. */
const SECRET_LABEL: Partial<Record<Connection["type"], string>> = { sonarqube: "Token", rancher: "API token", postgresql: "Password", mongodb: "Password", rabbitmq: "Password", prometheus: "Bearer token (facoltativo)", grafana: "API token" };
const counted = (f: Lint[]) => ({ error: f.filter((x) => x.severity === "error" || x.severity === "critical").length, warning: f.filter((x) => x.severity === "warning").length });
const when = (t: string) => t.replace("T", " ").replace("Z", " UTC");

/** One line on what a snapshot covers. */
function summary(s: InventorySnapshot): string {
  switch (s.type) {
    case "kubernetes": return `Kubernetes ${s.server_version || "?"} · contesto ${s.context} · namespace ${s.namespaces.join(", ") || "nessuno"} · ${s.workloads.length} workload, ${s.services} Service, ${s.ingresses} Ingress`;
    case "postgresql": return `PostgreSQL ${Math.floor(s.version_num / 10000)}.${s.version_num % 10000} · ${s.server} · ${s.in_recovery ? "replica" : "primario"} · ${s.databases.length} database · ${s.connections} connessioni`;
    case "mongodb": return `MongoDB ${s.version} · ${s.topology}${s.replica_set ? ` ${s.replica_set}` : ""} · ${s.databases.length} database`;
    case "rabbitmq": return `RabbitMQ ${s.version} · ${s.cluster_name} · ${s.nodes.length} nodi · ${s.queues.length} code`;
    case "rancher": return `Rancher ${s.version || "?"} · ${s.host} · ${s.clusters.length} cluster`;
    case "aws": return `Account ${s.account}${s.profile ? ` · profilo ${s.profile}` : ""} · ${s.regions.join(", ")} · ${s.eks.length} EKS, ${s.rds.length} RDS, ${s.vpcs.length} VPC`;
    case "prometheus": return `Prometheus ${s.version || "?"} · ${s.host} · ${s.targets.length} target, ${s.rules_count} regole, ${s.firing_alerts.length} alert attivi`;
    case "grafana": return `Grafana ${s.version || "?"} · ${s.host} · ${s.datasources.length} datasource, ${s.dashboards.length} dashboard`;
  }
}

const SEVERITY_CLASS: Record<string, string> = { critical: "text-red-800", error: "text-red-700", warning: "text-amber-700", info: "text-stone-500" };

/** Saves one asset through the usual document path: validation, revision check, atomic write. */
async function saveAsset(meta: Meta, body: string, original: { id: string; revision: string } | null): Promise<Status> {
  const [, status] = await api.docSave({ original_id: original?.id ?? null, base_revision: original?.revision ?? null, meta, body, bump: null, note: null, today: localToday() });
  return status;
}

function ConnectionForm({ initial, onDone, onCancel }: { initial: ConnectionView | Connection; onDone: (id: string) => void; onCancel: () => void }) {
  const [c, setC] = useState<Connection>({ ...initial });
  const [namespaces, setNamespaces] = useState((initial.namespaces ?? []).join(", "));
  const [projects, setProjects] = useState((initial.projects ?? []).join(", "));
  const [regions, setRegions] = useState((initial.regions ?? []).join(", "));
  const [port, setPort] = useState(initial.port ? String(initial.port) : "");
  const [token, setToken] = useState("");
  const [contexts, setContexts] = useState<string[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const isNew = !("token" in initial) && !initial.id;
  const hasToken = "token" in initial && initial.token;
  const set = (k: keyof Connection, v: string) => setC((x) => ({ ...x, [k]: v }));
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

  useEffect(() => {
    if (c.type === "kubernetes") api.discoveryContexts().then(setContexts, (e) => setErrors([errorText(e)]));
  }, [c.type]);

  const save = async () => {
    const base = { id: c.id, type: c.type, label: c.label };
    const env = { environment: c.environment };
    const conn: Connection = {
      kubernetes: { ...base, ...env, context: c.context, cluster: c.cluster, namespaces: list(namespaces) },
      sonarqube: { ...base, url: c.url?.trim(), projects: list(projects) },
      postgresql: { ...base, ...env, host: c.host?.trim(), port: port ? Number(port) : undefined, database: c.database?.trim(), user: c.user?.trim(), tls: c.tls || "verify" },
      mongodb: { ...base, ...env, uri: c.uri?.trim(), user: c.user?.trim(), database: c.database?.trim() },
      rabbitmq: { ...base, ...env, url: c.url?.trim(), user: c.user?.trim() },
      rancher: { ...base, ...env, url: c.url?.trim() },
      aws: { ...base, ...env, profile: c.profile?.trim(), regions: list(regions) },
      prometheus: { ...base, ...env, url: c.url?.trim() },
      grafana: { ...base, ...env, url: c.url?.trim() },
    }[c.type];
    try {
      await api.discoveryConnectionSave(conn, token || null);
      onDone(conn.id);
    } catch (e) {
      setErrors(Array.isArray(e) ? e.map(String) : [errorText(e)]);
    }
  };

  // The hint stays outside the label, so the field's accessible name is the label alone.
  const field = (label: string, el: React.ReactNode, hint?: string) => (
    <div className="text-sm">
      <label className="block">
        <span className="mb-1 block font-medium">{label}</span>
        {el}
      </label>
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );

  return (
    <form className="max-w-xl space-y-4" aria-label="Connessione" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h2 className="text-xl font-semibold">{isNew ? "Nuova connessione" : `Connessione ${initial.id}`} · {CONNECTION_LABEL[c.type]}</h2>
      {field("Id", <input className={input} value={c.id} disabled={!isNew} onChange={(e) => set("id", e.target.value)} />, "lettere minuscole, cifre e -")}
      {field("Descrizione", <input className={input} value={c.label ?? ""} onChange={(e) => set("label", e.target.value)} />)}
      {c.type === "kubernetes" && (
        <>
          {field(
            "Contesto kubectl",
            contexts && contexts.length > 0 ? (
              <select className={input} value={c.context ?? ""} onChange={(e) => set("context", e.target.value)}>
                <option value="">Scegli…</option>
                {contexts.map((x) => <option key={x}>{x}</option>)}
              </select>
            ) : (
              <input className={input} value={c.context ?? ""} placeholder={contexts === null ? "lettura dei contesti…" : "nessun contesto nel kubeconfig: scrivilo a mano"} onChange={(e) => set("context", e.target.value)} />
            ),
            "dal tuo kubeconfig: Stratum legge solo i nomi e usa le credenziali che kubectl già usa",
          )}
          {field("Nome del cluster nell'inventario", <input className={input} value={c.cluster ?? ""} onChange={(e) => set("cluster", e.target.value)} />)}
        </>
      )}
      {c.type !== "sonarqube" && field("Ambiente", (
        <select className={input} value={c.environment ?? ""} onChange={(e) => set("environment", e.target.value)}>
          <option value="">Scegli…</option>
          {ENVIRONMENTS.map((x) => <option key={x}>{x}</option>)}
        </select>
      ))}
      {c.type === "kubernetes" && field("Namespace", <input className={input} value={namespaces} onChange={(e) => setNamespaces(e.target.value)} />, "separati da virgola; vuoto = tutti tranne kube-*. Con permessi limitati elenca quelli autorizzati.")}
      {(c.type === "sonarqube" || c.type === "rabbitmq" || c.type === "rancher" || c.type === "prometheus" || c.type === "grafana") && field(
        c.type === "rabbitmq" ? "URL della Management API" : "URL del server",
        <input className={input} value={c.url ?? ""} placeholder={{ sonarqube: "https://sonar.example.com", rabbitmq: "https://rabbit.example.com:15671", rancher: "https://rancher.example.com", prometheus: "https://prometheus.example.com", grafana: "https://grafana.example.com" }[c.type]} onChange={(e) => set("url", e.target.value)} />,
        "HTTPS; HTTP solo verso questo computer",
      )}
      {c.type === "sonarqube" && field("Progetti", <input className={input} value={projects} onChange={(e) => setProjects(e.target.value)} />, "chiavi separate da virgola; vuoto = tutti quelli visibili al token")}
      {c.type === "postgresql" && (
        <>
          {field("Host", <input className={input} value={c.host ?? ""} placeholder="db.example.com" onChange={(e) => set("host", e.target.value)} />)}
          {field("Porta", <input className={input} inputMode="numeric" value={port} placeholder="5432" onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} />)}
          {field("Database", <input className={input} value={c.database ?? ""} placeholder="postgres" onChange={(e) => set("database", e.target.value)} />)}
          {field("TLS", (
            <select className={input} value={c.tls || "verify"} onChange={(e) => set("tls", e.target.value)}>
              <option value="verify">Obbligatorio, certificato verificato</option>
              <option value="disable">Disattivato (solo verso questo computer)</option>
            </select>
          ))}
        </>
      )}
      {c.type === "mongodb" && (
        <>
          {field("Connection string", <input className={input} value={c.uri ?? ""} placeholder="mongodb://db1.example.com,db2.example.com/?replicaSet=rs0&tls=true" onChange={(e) => set("uri", e.target.value)} />, "senza utente né password; remoto solo con tls=true o mongodb+srv")}
          {field("Database di autenticazione", <input className={input} value={c.database ?? ""} placeholder="admin" onChange={(e) => set("database", e.target.value)} />)}
        </>
      )}
      {(c.type === "postgresql" || c.type === "mongodb" || c.type === "rabbitmq") && field(
        "Utente",
        <input className={input} value={c.user ?? ""} autoComplete="off" onChange={(e) => set("user", e.target.value)} />,
        { postgresql: "un ruolo con pg_monitor basta", mongodb: "vuoto = nessuna autenticazione; il ruolo clusterMonitor basta", rabbitmq: "un utente con tag monitoring basta" }[c.type],
      )}
      {c.type === "aws" && (
        <>
          {field("Profilo AWS CLI", <input className={input} value={c.profile ?? ""} placeholder="vuoto = profilo predefinito" onChange={(e) => set("profile", e.target.value)} />, "le credenziali restano alla AWS CLI (SSO o profilo): Stratum non le vede né le salva. Basta la policy ReadOnlyAccess.")}
          {field("Regioni", <input className={input} value={regions} placeholder="eu-west-1, eu-central-1" onChange={(e) => setRegions(e.target.value)} />, "separate da virgola")}
        </>
      )}
      {SECRET_LABEL[c.type] && field(
        SECRET_LABEL[c.type]!,
        <input className={input} type="password" autoComplete="off" value={token} placeholder={hasToken ? "salvato nel portachiavi: lascia vuoto per mantenerlo" : c.type === "sonarqube" ? "token utente con permesso Browse" : ""} onChange={(e) => setToken(e.target.value)} />,
        "salvato nel portachiavi del sistema, mai nel workspace",
      )}
      {errors.length > 0 && <ul role="alert" className="list-disc rounded bg-red-50 py-2 pr-2 pl-6 text-sm text-red-800">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <div className="flex gap-2">
        <button type="submit" className={primary}>Salva connessione</button>
        <button type="button" className={button} onClick={onCancel}>Annulla</button>
      </div>
    </form>
  );
}

function InventoryView({ snap, assets, onSaved }: { snap: InventorySnapshot; assets: Summary[]; onSaved: (s: Status) => void }) {
  const today = localToday();
  const p = useMemo(() => plan(snap, assets, today), [snap, assets, today]);
  const linkable = assets.filter((a) => typeof a.meta.source_ref !== "string");
  const [checked, setChecked] = useState<Set<string>>(() => new Set(p.rows.filter((r) => r.status === "new" || r.status === "changed").map((r) => r.item.ref)));
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [criticality, setCriticality] = useState("medium");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: number; errors: string[] } | null>(null);

  const toggle = (ref: string) => setChecked((s) => { const n = new Set(s); if (n.has(ref)) n.delete(ref); else n.add(ref); return n; });

  const runImport = async () => {
    setBusy(true);
    const errors: string[] = [];
    let ok = 0;
    for (const row of p.rows.filter((r) => checked.has(r.item.ref))) {
      try {
        const linked = row.status === "conflict" ? null : row.asset?.id;
        const targetId = linked ?? targets[row.item.ref] ?? "";
        if (row.status === "conflict" && !targetId) throw new Error("id già in uso da un altro asset: scegli un asset da collegare");
        if (targetId) {
          const doc = await api.docGet(targetId);
          onSaved(await saveAsset(mergeAsset(doc.meta, row.item, snap.environment, today), doc.body, { id: doc.id, revision: doc.revision }));
        } else {
          const { meta, body } = newAsset(row.item, snap.environment, today, criticality);
          onSaved(await saveAsset(meta, body, null));
        }
        ok++;
      } catch (e) {
        errors.push(`${row.item.title}: ${errorText(e)}`);
      }
    }
    setResult({ ok, errors });
    setChecked(new Set());
    setBusy(false);
  };

  const counts = counted(snap.findings);
  const errors = snap.type === "aws" ? snap.errors : [];

  return (
    <div className="space-y-6">
      <p className="text-sm text-stone-600">{summary(snap)} · rilevato {when(snap.taken_at)}</p>
      {errors.length > 0 && <ul role="alert" className="list-disc rounded bg-amber-50 py-2 pr-2 pl-6 text-sm text-amber-900">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      <section aria-label="Import nell'inventario" className="rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Import nell'inventario</h3>
          <div className="flex items-center gap-2 text-sm">
            <label className="flex items-center gap-1">Criticità dei nuovi asset
              <select className="rounded border border-stone-300 px-1 py-1" value={criticality} onChange={(e) => setCriticality(e.target.value)}>
                {Object.entries(CRITICALITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <button className={primary} disabled={busy || checked.size === 0} onClick={runImport}>{busy ? "Import…" : `Importa selezionati (${checked.size})`}</button>
          </div>
        </div>
        <p className="mt-1 text-xs text-stone-500">Evidenza «rilevato», versione, ambiente e collocazione (cluster, namespace, account, regione) vengono dalla lettura. Owner, criticità, SLO e il resto restano quelli scritti a mano. Tipo ed esposizione dei nuovi asset sono stime.</p>
        {result && (
          <div role="status" className={`mt-2 rounded px-2 py-1 text-sm ${result.errors.length ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}>
            {result.ok} asset salvati.{result.errors.length > 0 && <ul className="ml-5 list-disc">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </div>
        )}
        <table className="mt-3 w-full text-sm [&_td]:pr-3 [&_th]:pr-3">
          <thead className="text-left text-xs text-stone-500">
            <tr><th className="w-8" /><th>Elemento</th><th>Dettagli</th><th>Versione</th><th>Stato</th><th>Asset</th><th>Rilievi</th></tr>
          </thead>
          <tbody>
            {p.rows.map((r) => {
              const f = counted(r.item.findings);
              return (
                <tr key={r.item.ref} className="border-t border-stone-100 align-top">
                  <td className="py-1.5"><input type="checkbox" aria-label={`Seleziona ${r.item.ref}`} checked={checked.has(r.item.ref)} onChange={() => toggle(r.item.ref)} /></td>
                  <td className="py-1.5"><span className="text-xs text-stone-500">{r.item.label}</span><br />{r.item.title}</td>
                  <td className="py-1.5 font-mono text-xs break-all">{r.item.details.join(" · ")}</td>
                  <td className="py-1.5 text-xs">{r.item.version || "—"}</td>
                  <td className="py-1.5">{STATUS_LABEL[r.status]}{r.changes.map((c) => <div key={c} className="text-xs text-stone-500">{c}</div>)}</td>
                  <td className="py-1.5">
                    {r.asset && r.status !== "conflict" ? <span className="font-mono text-xs">{r.asset.id}</span> : (
                      <select aria-label={`Asset per ${r.item.title}`} className="max-w-56 rounded border border-stone-300 px-1 py-0.5 text-xs" value={targets[r.item.ref] ?? ""} onChange={(e) => setTargets((t) => ({ ...t, [r.item.ref]: e.target.value }))}>
                        <option value="">{r.status === "conflict" ? "scegli l'asset da collegare…" : `nuovo: ${r.item.proposedId}`}</option>
                        {linkable.map((a) => <option key={a.id} value={a.id}>collega a {a.title} ({a.id})</option>)}
                      </select>
                    )}
                  </td>
                  <td className="py-1.5 text-xs">{r.item.findings.length === 0 ? "—" : `${f.error} errori, ${f.warning} avvisi`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {p.missing.length > 0 && (
          <div className="mt-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900" aria-label="Non più rilevati">
            <strong>Non più rilevati</strong> nell'ambito letto: {p.missing.map((a) => a.title).join(", ")}. Nessuna modifica automatica: verifica se sono dismessi e aggiorna il ciclo di vita.
          </div>
        )}
      </section>

      <section aria-label="Rilievi di configurazione" className="rounded-lg border border-stone-200 bg-white p-4">
        <h3 className="font-semibold">Rilievi di configurazione ({counts.error} errori, {counts.warning} avvisi)</h3>
        <p className="text-xs text-stone-500">{snap.type === "kubernetes" ? "Le stesse regole di Infrastructure Studio, applicate allo stato reale del cluster." : "Regole deterministiche sulla configurazione letta: da valutare nel contesto (ambiente, servizi gestiti)."}</p>
        <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto text-sm">
          {snap.findings.filter((f) => snap.type !== "kubernetes" || f.severity !== "info").map((f, i) => (
            <li key={i}><span className={`font-medium ${SEVERITY_CLASS[f.severity]}`}>{f.severity}</span> <span className="font-mono text-xs text-stone-500">{f.file}</span> {f.message}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function SonarView({ snap, assets, onSaved }: { snap: SonarSnapshot; assets: Summary[]; onSaved: (s: Status) => void }) {
  const [links, setLinks] = useState<Record<string, string>>(() => Object.fromEntries(snap.projects.map((p) => [p.key, assets.find((a) => a.meta.sonar_project === p.key)?.id ?? ""])));
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const update = async () => {
    setBusy(true);
    const errors: string[] = [];
    let ok = 0;
    for (const p of snap.projects) {
      const id = links[p.key];
      if (!id) continue;
      try {
        const doc = await api.docGet(id);
        onSaved(await saveAsset({ ...doc.meta, ...qualityFields(p, localToday()) } as Meta, doc.body, { id: doc.id, revision: doc.revision }));
        ok++;
      } catch (e) {
        errors.push(`${p.key}: ${errorText(e)}`);
      }
    }
    setResult(`${ok} asset aggiornati.${errors.length ? ` Errori: ${errors.join("; ")}` : ""}`);
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-stone-600">SonarQube {snap.server_version} · {snap.url} · rilevato {when(snap.taken_at)} · {snap.projects.length} progetti</p>
      {snap.errors.length > 0 && <ul role="alert" className="list-disc rounded bg-amber-50 py-2 pr-2 pl-6 text-sm text-amber-900">{snap.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <section aria-label="Progetti SonarQube" className="rounded-lg border border-stone-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Progetti</h3>
          <button className={primary} disabled={busy || !Object.values(links).some(Boolean)} onClick={update}>Aggiorna asset collegati</button>
        </div>
        <p className="text-xs text-stone-500">Collega ogni progetto all'asset che lo rappresenta: Quality Gate e coverage entrano nella scheda, il resto nella vista Quality & Reliability.</p>
        {result && <p role="status" className="mt-2 text-sm">{result}</p>}
        <table className="mt-3 w-full text-sm [&_td]:pr-3 [&_th]:pr-3">
          <thead className="text-left text-xs text-stone-500">
            <tr><th>Progetto</th><th>Quality Gate</th><th>Coverage</th><th>Bug</th><th>Vulnerabilità</th><th>Hotspot</th><th>Debito</th><th>Asset</th></tr>
          </thead>
          <tbody>
            {snap.projects.map((p) => (
              <tr key={p.key} className="border-t border-stone-100">
                <td className="py-1.5">{p.name}<div className="font-mono text-xs text-stone-500">{p.key}</div></td>
                <td className={p.gate === "ERROR" ? "text-red-700" : p.gate === "OK" ? "text-emerald-700" : ""}>{GATE_LABEL[p.gate] ?? p.gate}</td>
                <td>{p.coverage === null ? "—" : `${p.coverage}%`}</td>
                <td>{p.bugs ?? "—"}</td>
                <td>{p.vulnerabilities ?? "—"}</td>
                <td>{p.hotspots ?? "—"}</td>
                <td>{debtDays(p.debt_minutes) === null ? "—" : `${debtDays(p.debt_minutes)} g`}</td>
                <td>
                  <select aria-label={`Asset per ${p.key}`} className="max-w-56 rounded border border-stone-300 px-1 py-0.5 text-xs" value={links[p.key] ?? ""} onChange={(e) => setLinks((l) => ({ ...l, [p.key]: e.target.value }))}>
                    <option value="">non collegato</option>
                    {assets.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.id})</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/** Where a connection points, in a few words. */
function target(c: Connection): string {
  switch (c.type) {
    case "kubernetes": return c.context ?? "";
    case "postgresql": return `${c.host}:${c.port || 5432}`;
    case "mongodb": return c.uri?.split("://")[1]?.split(/[/?]/)[0] ?? "";
    case "aws": return `${c.profile || "profilo predefinito"} · ${c.regions?.join(", ")}`;
    default: return c.url ?? "";
  }
}

export function Discovery({ onStatus }: { onStatus: (s: Status) => void }) {
  const [conns, setConns] = useState<ConnectionView[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<ConnectionView | Connection | null>(null);
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot | null>>({});
  const [assets, setAssets] = useState<Summary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const reload = async (select?: string) => {
    const list = await api.discoveryConnections();
    setConns(list);
    setSelected((s) => select ?? (s && list.some((c) => c.id === s) ? s : (list[0]?.id ?? null)));
  };
  const reloadAssets = () => api.docList("asset").then(setAssets, () => setAssets([]));

  useEffect(() => {
    reload().catch((e) => setError(errorText(e)));
    reloadAssets();
  }, []);

  useEffect(() => {
    setConfirmDelete(false);
    if (selected && !(selected in snapshots)) api.discoverySnapshot(selected).then((s) => setSnapshots((m) => ({ ...m, [selected]: s })), () => {});
  }, [selected]);

  const conn = conns.find((c) => c.id === selected);
  const snap = selected ? snapshots[selected] : null;

  const run = async () => {
    if (!conn) return;
    setBusy(true);
    setError(null);
    try {
      const s = await api.discoveryRun(conn.id);
      setSnapshots((m) => ({ ...m, [conn.id]: s }));
      await reloadAssets();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!conn) return;
    if (!confirmDelete) return setConfirmDelete(true);
    try {
      await api.discoveryConnectionDelete(conn.id);
      setSnapshots((m) => { const n = { ...m }; delete n[conn.id]; return n; });
      await reload();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const saved = (s: Status) => {
    onStatus(s);
    reloadAssets();
  };

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-stone-200 bg-white px-5 py-3">
        <h1 className="font-semibold">Live Discovery</h1>
        <p className="text-xs text-stone-500">Connessioni in sola lettura ad ambienti che autorizzi tu: solo richieste fisse di lettura scelte da Stratum, mai Secret, ConfigMap o dati applicativi. Credenziali nel portachiavi del sistema; AWS usa il tuo profilo della CLI. Ogni comando e richiesta è registrato in <code>audit/discovery-*.jsonl</code>.</p>
      </header>
      {error && <p role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Connessioni" className="w-60 shrink-0 overflow-y-auto border-r border-stone-200 bg-white">
          {conns.map((c) => (
            <button key={c.id} onClick={() => { setSelected(c.id); setEditing(null); }} className={`block w-full px-4 py-3 text-left ${c.id === selected && !editing ? "bg-teal-50" : "hover:bg-stone-100"}`}>
              <span className="block text-sm font-medium">{c.label || c.id}</span>
              <span className="block text-xs text-stone-500">{CONNECTION_LABEL[c.type]} · {[c.environment, target(c)].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
          <div className="space-y-1.5 p-3">
            {(Object.keys(CONNECTION_LABEL) as Connection["type"][]).map((t) => (
              <button key={t} className={`${button} w-full`} onClick={() => setEditing({ id: "", type: t, ...(t === "sonarqube" ? {} : { environment: "dev" }) })}>+ {CONNECTION_LABEL[t]}</button>
            ))}
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto px-6 py-6">
          {editing ? (
            <ConnectionForm key={editing.id || editing.type} initial={editing} onCancel={() => setEditing(null)} onDone={(id) => { setEditing(null); reload(id); }} />
          ) : conn ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-semibold">{conn.label || conn.id}</h2>
                  <p className="text-sm text-stone-600">
                    {conn.type === "kubernetes"
                      ? `Contesto ${conn.context} · cluster ${conn.cluster} · ambiente ${conn.environment} · namespace ${conn.namespaces?.join(", ") || "tutti tranne kube-*"}`
                      : conn.type === "sonarqube"
                        ? `${conn.url} · progetti ${conn.projects?.join(", ") || "tutti i visibili"} · token ${conn.token ? "nel portachiavi" : "mancante"}`
                        : [target(conn), `ambiente ${conn.environment}`, conn.user && `utente ${conn.user}`, SECRET_LABEL[conn.type] && `${SECRET_LABEL[conn.type]!.toLowerCase()} ${conn.token ? "nel portachiavi" : "mancante"}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button className={primary} disabled={busy} onClick={run}>{busy ? "Lettura in corso…" : "Esegui (sola lettura)"}</button>
                  <button className={button} onClick={() => setEditing(conn)}>Modifica</button>
                  <button className={button} onClick={remove}>{confirmDelete ? "Conferma eliminazione" : "Elimina"}</button>
                </div>
              </div>
              {snap ? (
                snap.type === "sonarqube" ? <SonarView key={snap.taken_at} snap={snap} assets={assets} onSaved={saved} /> : <InventoryView key={snap.taken_at} snap={snap} assets={assets} onSaved={saved} />
              ) : (
                <p className="text-sm text-stone-500">Nessuna lettura ancora. «Esegui» legge l'ambiente e salva il risultato sanitizzato in <code>discovery/{conn.id}.json</code>.</p>
              )}
            </div>
          ) : (
            <div className="max-w-xl text-sm text-stone-600">
              <p>Nessuna connessione in questo workspace. Le connessioni stanno nel workspace a cui appartengono: quelle aziendali non compaiono in un workspace personale.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

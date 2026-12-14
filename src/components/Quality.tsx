import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { GATE_LABEL, debtDays, qualityRows, type QualityRow, type Snapshot } from "../lib/discovery";
import { CRITICALITY_LABEL } from "../lib/editor";

/** Quality & Reliability: quality, live configuration and risk side by side, per asset. */
export function Quality({ onOpen }: { onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<QualityRow[] | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const [taken, setTaken] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [assets, risks, conns] = await Promise.all([api.docList("asset"), api.docList("risk"), api.discoveryConnections()]);
      const snaps = (await Promise.all(conns.map((c) => api.discoverySnapshot(c.id)))).filter((s): s is Snapshot => !!s);
      setTaken(snaps.map((s) => `${s.connection} (${s.taken_at.slice(0, 10)})`));
      setRows(qualityRows(assets, risks, snaps));
    })().catch((e) => setError(errorText(e)));
  }, []);

  const shown = (rows ?? []).filter((r) => !onlyFlagged || r.reasons.length > 0);

  return (
    <div className="h-full overflow-y-auto px-8 py-6">
      <h1 className="text-2xl font-semibold">Quality & Reliability</h1>
      <p className="mt-1 max-w-3xl text-sm text-stone-600">
        Per ogni asset: Quality Gate e metriche SonarQube del progetto collegato, rilievi di configurazione del workload rilevato su Kubernetes, rischio aperto più alto.
        L'ordine segue la criticità dell'asset moltiplicata per i segnali (gate non superato, vulnerabilità, errori live, rischi alti, avvisi, coverage sotto il 60%): serve a leggere prima ciò che pesa di più, non sostituisce la prioritizzazione del backlog.
      </p>
      <p className="mt-1 text-xs text-stone-500">Fonti: {taken.length ? taken.join(", ") : "nessuna lettura Live Discovery: solo inventario e rischi"}.</p>
      {error && <p role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Solo asset con segnalazioni
      </label>
      <table className="mt-3 w-full text-sm [&_td]:pr-3 [&_th]:pr-3" aria-label="Qualità per asset">
        <thead className="text-left text-xs text-stone-500">
          <tr><th>Asset</th><th>Criticità</th><th>Quality Gate</th><th>Coverage</th><th>Vulnerabilità</th><th>Debito</th><th>Live</th><th>Rischio</th><th>Perché</th></tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.asset.id} className="border-t border-stone-100 align-top">
              <td className="py-1.5"><button className="text-left text-teal-800 hover:underline" onClick={() => onOpen(r.asset.id)}>{r.asset.title}</button></td>
              <td>{CRITICALITY_LABEL[r.criticality] ?? r.criticality}</td>
              <td className={r.project?.gate === "ERROR" ? "text-red-700" : ""}>{r.project ? (GATE_LABEL[r.project.gate] ?? r.project.gate) : "—"}</td>
              <td>{r.project?.coverage != null ? `${r.project.coverage}%` : "—"}</td>
              <td>{r.project?.vulnerabilities ?? "—"}</td>
              <td>{r.project && debtDays(r.project.debt_minutes) !== null ? `${debtDays(r.project.debt_minutes)} g` : "—"}</td>
              <td>{r.liveErrors || r.liveWarnings ? `${r.liveErrors} err, ${r.liveWarnings} avv` : "—"}</td>
              <td>{r.maxRisk || "—"}</td>
              <td className="text-xs">{r.reasons.join(" · ") || "nessuna segnalazione"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows && shown.length === 0 && <p className="mt-4 text-sm text-stone-500">Nessun asset con segnalazioni.</p>}
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { Template } from "../lib/commands";
import { walk, walkMarkdown, type DecisionTree, type TreeStep } from "../lib/runbook";

interface Props {
  tree: DecisionTree;
  runbook: string;
  /** Opens Command Studio on the technologies of a suggested command. */
  onCommands?: (techs: string[]) => void;
}

/** Interactive walk through a troubleshooting tree: one question at a time, with notes. */
export function DecisionTreePanel({ tree, runbook, onCommands }: Props) {
  const [path, setPath] = useState<TreeStep[]>([]);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const [commands, setCommands] = useState<Map<string, Template>>(new Map());
  useEffect(() => {
    api.commandsCatalog().then((c) => setCommands(new Map(c.flatMap((t) => t.commands.map((x) => [x.id, x] as const)))), () => {});
  }, []);
  useEffect(() => { setPath([]); setNote(""); }, [runbook]);

  const byId = useMemo(() => new Map(tree.nodes.map((n) => [n.id, n])), [tree]);
  const { node, outcome } = walk(tree, path);
  const answer = (i: number) => {
    if (!node) return;
    setPath([...path, { node: node.id, answer: i, note }]);
    setNote("");
    setCopied(false);
  };
  const back = () => {
    setNote(path[path.length - 1]?.note ?? "");
    setPath(path.slice(0, -1));
    setCopied(false);
  };
  const command = node?.command ? commands.get(node.command) : undefined;

  return (
    <section aria-label="Albero decisionale" className="mt-6 max-w-3xl rounded-lg border border-teal-200 bg-white p-5">
      <h2 className="font-semibold">Albero decisionale: {tree.title}</h2>
      {path.length > 0 && (
        <ol className="mt-3 space-y-1 text-sm text-stone-600" aria-label="Percorso">
          {path.map((s, i) => {
            const n = byId.get(s.node);
            return (
              <li key={i}>
                {i + 1}. {n?.question} — <strong className="text-stone-800">{n?.answers[s.answer]?.label}</strong>
                {s.note && <span className="block pl-4 text-stone-500">Nota: {s.note}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {node && (
        <div className="mt-4">
          <p className="font-medium" aria-live="polite">{path.length + 1}. {node.question}</p>
          {node.hint && <p className="mt-1 text-sm text-stone-600">{node.hint}</p>}
          {node.command && (
            <p className="mt-2 text-sm">
              Comando suggerito: <span className="font-mono">{command?.title ?? node.command}</span>
              {command && onCommands && (
                <button onClick={() => onCommands([command.tech])} className="ml-2 text-teal-700 hover:underline">Apri in Command Studio →</button>
              )}
            </p>
          )}
          <label className="mt-3 block text-sm">
            <span className="text-stone-600">Nota sul risultato osservato</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            {node.answers.map((a, i) => (
              <button key={i} onClick={() => answer(i)} className="rounded border border-stone-300 px-3 py-1.5 text-sm hover:border-teal-600">{a.label}</button>
            ))}
          </div>
        </div>
      )}
      {outcome && (
        <p role="status" className="mt-4 rounded bg-teal-50 px-3 py-2 text-sm text-teal-900"><strong>Esito:</strong> {outcome}</p>
      )}
      <div className="mt-4 flex gap-3 text-sm">
        {path.length > 0 && <button onClick={back} className="text-teal-700 hover:underline">← Indietro</button>}
        {path.length > 0 && <button onClick={() => { setPath([]); setNote(""); }} className="text-teal-700 hover:underline">Ricomincia</button>}
        {path.length > 0 && (
          <button
            onClick={() => navigator.clipboard.writeText(walkMarkdown(tree, path, runbook)).then(() => setCopied(true))}
            className="text-teal-700 hover:underline"
          >
            {copied ? "Percorso copiato" : "Copia percorso (Markdown)"}
          </button>
        )}
      </div>
    </section>
  );
}

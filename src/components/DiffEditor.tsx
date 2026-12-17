// Side-by-side Monaco Diff Editor (offline, Dark/Light synced) for Configuration Workbench (WP-2.1, WP-2.2).
import * as monaco from "monaco-editor/editor/editor.api";
import "monaco-editor/languages/definitions/dockerfile/register";
import "monaco-editor/languages/definitions/hcl/register";
import "monaco-editor/languages/definitions/ini/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/powershell/register";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/sql/register";
import "monaco-editor/languages/definitions/xml/register";
import "monaco-editor/languages/definitions/yaml/register";
import { useEffect, useRef } from "react";

export interface DiffEditorProps {
  path: string;
  original: string;
  modified: string;
  language: string;
  readOnly?: boolean;
  onChange?: (modified: string) => void;
  label: string;
}

export default function DiffEditor({ path, original, modified, language, readOnly, onChange, label }: DiffEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const diff = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const changeRef = useRef(onChange);
  const syncing = useRef(false);
  changeRef.current = onChange;

  useEffect(() => {
    const editor = monaco.editor.createDiffEditor(host.current!, {
      automaticLayout: true,
      theme: document.documentElement.classList.contains("dark") ? "vs-dark" : "vs",
      renderSideBySide: true,
      readOnly: !!readOnly,
      originalEditable: false,
      fontSize: 13,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      ariaLabel: label,
    });
    diff.current = editor;
    const obs = new MutationObserver(() => {
      monaco.editor.setTheme(document.documentElement.classList.contains("dark") ? "vs-dark" : "vs");
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      obs.disconnect();
      const model = editor.getModel();
      editor.dispose();
      model?.original?.dispose();
      model?.modified?.dispose();
      diff.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const editor = diff.current;
    if (!editor) return;
    const prev = editor.getModel();
    const origModel = monaco.editor.createModel(original, language);
    const modModel = monaco.editor.createModel(modified, language);
    editor.setModel({ original: origModel, modified: modModel });
    prev?.original?.dispose();
    prev?.modified?.dispose();
    const sub = modModel.onDidChangeContent(() => {
      if (!syncing.current) changeRef.current?.(modModel.getValue());
    });
    return () => sub.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, language]);

  useEffect(() => {
    const m = diff.current?.getModel();
    syncing.current = true;
    if (m?.original && m.original.getValue() !== original) m.original.setValue(original);
    if (m?.modified && m.modified.getValue() !== modified) m.modified.setValue(modified);
    syncing.current = false;
  }, [original, modified]);

  useEffect(() => {
    diff.current?.updateOptions({ readOnly: !!readOnly });
  }, [readOnly]);

  return <div ref={host} className="h-full min-h-0 w-full" data-testid="diff-editor" />;
}

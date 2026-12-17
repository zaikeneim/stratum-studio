// Monaco, bundled locally: no CDN, works offline under the app's CSP.
import * as monaco from "monaco-editor/editor/editor.api";
// Only the editing features used here: find, folding, marker hover, F8 between findings.
import "monaco-editor/features/codicon/register";
import "monaco-editor/features/find/register";
import "monaco-editor/features/folding/register";
import "monaco-editor/features/hover/register";
import "monaco-editor/features/gotoError/register";
import "monaco-editor/features/gotoLine/register";
import "monaco-editor/features/bracketMatching/register";
import "monaco-editor/features/comment/register";
import "monaco-editor/features/contextmenu/register";
import "monaco-editor/features/clipboard/register";
import "monaco-editor/features/multicursor/register";
import "monaco-editor/features/linesOperations/register";
import "monaco-editor/features/wordHighlighter/register";
import "monaco-editor/languages/definitions/dockerfile/register";
import "monaco-editor/languages/definitions/hcl/register";
import "monaco-editor/languages/definitions/ini/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/powershell/register";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/sql/register";
import "monaco-editor/languages/definitions/xml/register";
import "monaco-editor/languages/definitions/yaml/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { useEffect, useRef } from "react";
import type { Lint } from "../lib/infra";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

const SEVERITY = {
  critical: monaco.MarkerSeverity.Error,
  error: monaco.MarkerSeverity.Error,
  warning: monaco.MarkerSeverity.Warning,
  info: monaco.MarkerSeverity.Info,
};

export interface CodeEditorProps {
  /** Identity of the document: a new path replaces the model and its undo history. */
  path: string;
  value: string;
  language: string;
  readOnly?: boolean;
  markers?: Lint[];
  onChange?: (value: string) => void;
  /** Line to reveal; `nonce` repeats a jump to the same line. */
  reveal?: { line: number; nonce: number } | null;
  label: string;
}

export default function CodeEditor({ path, value, language, readOnly, markers = [], onChange, reveal, label }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const changeRef = useRef(onChange);
  const syncing = useRef(false);
  changeRef.current = onChange;

  useEffect(() => {
    const e = monaco.editor.create(host.current!, {
      automaticLayout: true,
      theme: document.documentElement.classList.contains("dark") ? "vs-dark" : "vs",
      minimap: { enabled: false },
      fontSize: 13,
      tabSize: 2,
      insertSpaces: true,
      scrollBeyondLastLine: false,
      renderWhitespace: "boundary",
      ariaLabel: label,
      wordWrap: "off",
    });
    editor.current = e;
    const obs = new MutationObserver(() => {
      monaco.editor.setTheme(document.documentElement.classList.contains("dark") ? "vs-dark" : "vs");
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const sub = e.onDidChangeModelContent(() => {
      if (!syncing.current) changeRef.current?.(e.getValue());
    });
    return () => {
      obs.disconnect();
      sub.dispose();
      e.getModel()?.dispose();
      e.dispose();
      editor.current = null;
    };
    // The editor lives as long as the component; label changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const e = editor.current!;
    const old = e.getModel();
    e.setModel(monaco.editor.createModel(value, language));
    old?.dispose();
    // A new document: value is read once here, later updates come from typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, language]);

  useEffect(() => {
    const model = editor.current?.getModel();
    // External replacement (reload from disk, render output): keep in sync without firing user onChange.
    if (model && model.getValue() !== value) {
      syncing.current = true;
      model.setValue(value);
      syncing.current = false;
    }
  }, [value]);

  useEffect(() => {
    editor.current?.updateOptions({ readOnly: !!readOnly, ariaLabel: label });
  }, [readOnly, label]);

  useEffect(() => {
    const model = editor.current?.getModel();
    if (!model) return;
    const lines = model.getLineCount();
    monaco.editor.setModelMarkers(
      model,
      "stratum",
      markers.map((m) => {
        const line = Math.min(Math.max(m.line, 1), lines);
        return { severity: SEVERITY[m.severity], message: `${m.message} [${m.rule}]`, startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: model.getLineMaxColumn(line) };
      }),
    );
  }, [markers, path, value]);

  useEffect(() => {
    const e = editor.current;
    if (!e || !reveal) return;
    e.revealLineInCenter(reveal.line);
    e.setPosition({ lineNumber: reveal.line, column: 1 });
    e.focus();
  }, [reveal]);

  return <div ref={host} className="h-full min-h-0 w-full" data-testid="code-editor" />;
}

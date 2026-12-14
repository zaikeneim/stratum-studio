import { useState, type ComponentProps } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ExternalLink } from "./ExternalLink";

function CodeBlock(props: ComponentProps<"pre">) {
  const [copied, setCopied] = useState(false);
  // react-markdown renders <pre><code>…</code></pre>; take the text of the code child.
  const child = props.children as { props?: { children?: unknown } } | undefined;
  const text = String(child?.props?.children ?? "").replace(/\n$/, "");
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="group relative my-3">
      <pre className="overflow-x-auto rounded-md bg-stone-900 px-4 py-3 font-mono text-[13px] leading-6 text-stone-100">
        {props.children}
      </pre>
      <button
        onClick={copy}
        className="absolute top-2 right-2 rounded bg-stone-700 px-2 py-0.5 text-xs text-stone-100 opacity-0 transition group-hover:opacity-100 focus:opacity-100"
      >
        {copied ? "Copiato" : "Copia"}
      </button>
    </div>
  );
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-doc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: CodeBlock,
          a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

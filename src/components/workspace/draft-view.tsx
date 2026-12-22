"use client";

import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CITE_RE, resolveTokens, type FactLite } from "@/lib/facts";
import type { WsCitation } from "./types";
import { cx } from "@/components/ui";

/** Rewrites fact tokens to markdown links with a fact: scheme (rendered as chips) and cite tokens to cite: links. */
function tokensToLinks(markdown: string, facts: Map<string, FactLite>, citations: WsCitation[] = []) {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const withCites = markdown.replace(CITE_RE, (_, id: string) => (byId.has(id) ? `[\\[${byId.get(id)!.n}\\]](cite:${id})` : ""));
  return resolveTokens(withCites, facts)
    .map((s) => (s.kind === "text" ? s.text : `[${s.text.replace(/([\[\]\\])/g, "\\$1")}](fact:${s.state}/${s.key})`))
    .join("");
}

const docComponents: Components = {
  p: ({ children }) => <p className="mb-3.5 leading-7 text-ink">{children}</p>,
  h1: ({ children }) => <h3 className="mb-2 mt-5 text-base font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-5 text-base font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-2 mt-4 text-sm font-semibold uppercase tracking-wide text-ink-soft">{children}</h4>,
  ul: ({ children }) => <ul className="mb-3.5 list-disc space-y-1 pl-5 leading-7">{children}</ul>,
  ol: ({ children }) => <ol className="mb-3.5 list-decimal space-y-1.5 pl-5 leading-7">{children}</ol>,
  table: ({ children }) => <table className="mb-4 w-full border-collapse text-sm">{children}</table>,
  th: ({ children }) => <th className="border-b border-ink/20 py-1.5 pr-3 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-line py-1.5 pr-3 align-top">{children}</td>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  a: ({ href, children }) => {
    if (href?.startsWith("fact:")) {
      const [state, key] = href.slice(5).split("/");
      return (
        <span
          title={state === "missing" ? `Needs your input (${key})` : state === "proposed" ? `Suggested — confirm in “Needs your input” (${key})` : `From your answers (${key})`}
          className={cx(
            "rounded-[4px] px-[3px] py-px [box-decoration-break:clone]",
            state === "confirmed" && "bg-ok-soft/70 text-ink",
            state === "proposed" && "bg-accent-soft text-accent-deep underline decoration-dotted underline-offset-2",
            state === "missing" && "bg-warn-soft font-medium text-warn",
          )}
        >
          {children}
        </span>
      );
    }
    return <a href={href} className="underline underline-offset-2" target="_blank" rel="noreferrer">{children}</a>;
  },
};

export function DraftView({ markdown, facts, citations = [] }: { markdown: string; facts: Map<string, FactLite>; citations?: WsCitation[] }) {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const components: Components = {
    ...docComponents,
    a: (props) => {
      if (props.href?.startsWith("cite:")) {
        const c = byId.get(props.href.slice(5));
        return (
          <sup>
            <a href={c?.url} target="_blank" rel="noopener noreferrer" title={c?.title} className="ml-0.5 text-[11px] font-medium text-accent no-underline hover:underline">
              {props.children}
            </a>
          </sup>
        );
      }
      const A = docComponents.a as (p: typeof props) => React.ReactNode;
      return A(props);
    },
  };
  return (
    <div className="text-[15px]">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={(url) => (url.startsWith("fact:") || url.startsWith("cite:") ? url : defaultUrlTransform(url))}>
        {tokensToLinks(markdown, facts, citations)}
      </ReactMarkdown>
    </div>
  );
}

const chatComponents: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-0.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-0.5 pl-5">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="text-ink-soft">{children}</em>,
  a: ({ href, children }) => <a href={href} className="underline" target="_blank" rel="noreferrer">{children}</a>,
};

export function ChatMarkdown({ text }: { text: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={chatComponents}>{text}</ReactMarkdown>;
}

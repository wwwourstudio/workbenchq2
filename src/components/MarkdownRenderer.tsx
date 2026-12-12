import React, { memo, useCallback, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface MarkdownRendererProps {
  markdown: string;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
  compact?: boolean;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && !tok.startsWith('**') && tok.length > 2) {
      return (
        <em key={i} className="italic text-[#E4E6F0]">
          {tok.slice(1, -1)}
        </em>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="[overflow-wrap:anywhere] rounded border border-white/[0.08] bg-[#141419] px-1.5 py-0.5 font-mono text-[12px] text-[#FF8C5A]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const label = linkMatch[1];
      const href = linkMatch[2].trim();
      if (isSafeHttpUrl(href)) {
        return (
          <a
            key={i}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#FF8C5A] underline decoration-[#FF5516]/60 underline-offset-2 hover:text-white"
          >
            {label}
          </a>
        );
      }
      return <span key={i}>{label}</span>;
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const CodeBlockCard: React.FC<{
  lang: string;
  codeBody: string;
  isQasm: boolean;
  onLoadQasmToComposer?: (qasm: string, openBloch?: boolean) => void;
}> = ({ lang, codeBody, isQasm, onLoadQasmToComposer }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    navigator.clipboard?.writeText(codeBody).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }, [codeBody]);

  const displayLang = lang || (isQasm ? 'openqasm' : 'code');

  return (
    <div className="my-3 min-w-0 max-w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#07080C]">
      <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#0D0E14] px-3 py-1.5 font-mono text-[11px]">
        <span className="text-[#8E8E98]">{displayLang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[#9A9AA6] transition-colors hover:bg-white/[0.06] hover:text-white"
          aria-label="Copy code block"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-400" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[12px] leading-relaxed text-[#E4E4EA]">
        <code>{codeBody}</code>
      </pre>
      {isQasm && onLoadQasmToComposer && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] bg-[#0B0C11] px-3 py-2 text-[11px]">
          <span className="font-mono text-[#8E8E98]">OpenQASM circuit detected</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onLoadQasmToComposer(codeBody, false)}
              className="rounded border border-[#FF5516]/60 bg-[#FF5516]/15 px-2.5 py-1 font-medium text-white whitespace-nowrap hover:bg-[#FF5516]/30"
            >
              Load in Composer
            </button>
            <button
              type="button"
              onClick={() => onLoadQasmToComposer(codeBody, true)}
              className="rounded border border-white/[0.12] bg-[#121218] px-2.5 py-1 font-medium text-[#D4D4DC] whitespace-nowrap hover:text-white"
            >
              Open 3D Bloch
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = memo(
  ({ markdown, onLoadQasmToComposer, compact = false }) => {
    const elements = useMemo(() => {
      const blocks = markdown.replace(/\r\n/g, '\n').split(/(```[\s\S]*?```)/g);
      const out: React.ReactNode[] = [];
      let keyIdx = 0;

      for (const block of blocks) {
        if (block.startsWith('```') && block.endsWith('```')) {
          const headerMatch = block.match(/^```([a-zA-Z0-9_+-]*)\n/);
          const lang = (headerMatch?.[1] ?? '').toLowerCase();
          const codeBody = block.slice(3, -3).replace(/^[a-zA-Z0-9_+-]*\n/, '');
          const isQasm =
            lang.includes('qasm') ||
            /OPENQASM\s+[23]/i.test(codeBody) ||
            (/\b(qubit\[|qreg\s)/i.test(codeBody) && /\b(h|x|cx|rz|measure)\b/i.test(codeBody));

          out.push(
            <CodeBlockCard
              key={keyIdx++}
              lang={lang}
              codeBody={codeBody}
              isQasm={isQasm}
              onLoadQasmToComposer={onLoadQasmToComposer}
            />,
          );
          continue;
        }

        const lines = block.split('\n');
        let i = 0;
        while (i < lines.length) {
          const line = lines[i];
          const trimmed = line.trim();

          if (!trimmed) {
            i++;
            continue;
          }

          // Horizontal rule
          if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
            out.push(<hr key={keyIdx++} className="my-4 border-white/[0.08]" />);
            i++;
            continue;
          }

          // Markdown Table
          if (
            trimmed.startsWith('|') &&
            i + 1 < lines.length &&
            /^\|?[\s:-]+\|/.test(lines[i + 1].trim())
          ) {
            const headerCells = trimmed
              .split('|')
              .map((c) => c.trim())
              .filter(
                (_, idx, arr) =>
                  !(idx === 0 && arr[0] === '') && !(idx === arr.length - 1 && arr[arr.length - 1] === ''),
              );
            i += 2;
            const rows: string[][] = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) {
              const rowCells = lines[i]
                .trim()
                .split('|')
                .map((c) => c.trim())
                .filter(
                  (_, idx, arr) =>
                    !(idx === 0 && arr[0] === '') && !(idx === arr.length - 1 && arr[arr.length - 1] === ''),
                );
              rows.push(rowCells);
              i++;
            }

            out.push(
              <div key={keyIdx++} className="my-3.5 min-w-0 max-w-full overflow-x-auto rounded-lg border border-white/[0.08]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="bg-[#111116] text-[#A1A1AA]">
                    <tr>
                      {headerCells.map((cell, ci) => (
                        <th key={ci} className="border-b border-white/[0.08] px-3 py-2 font-semibold text-white">
                          {renderInlineMarkdown(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] bg-[#08080B] text-[#D4D4DC]">
                    {rows.map((r, ri) => (
                      <tr key={ri} className="hover:bg-white/[0.02]">
                        {headerCells.map((_, ci) => (
                          <td key={ci} className="px-3 py-2 align-top leading-relaxed">
                            {renderInlineMarkdown(r[ci] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>,
            );
            continue;
          }

          const h5 = trimmed.match(/^#####\s+(.+)$/);
          if (h5) {
            out.push(
              <h5 key={keyIdx++} className="mt-3 mb-1 text-[13.5px] font-semibold text-[#F1F2F6]">
                {renderInlineMarkdown(h5[1])}
              </h5>,
            );
            i++;
            continue;
          }

          const h4 = trimmed.match(/^####\s+(.+)$/);
          if (h4) {
            out.push(
              <h4 key={keyIdx++} className="mt-4 mb-1.5 font-display text-[14.5px] font-semibold text-white">
                {renderInlineMarkdown(h4[1])}
              </h4>,
            );
            i++;
            continue;
          }

          const h3 = trimmed.match(/^###\s+(.+)$/);
          if (h3) {
            out.push(
              <h3 key={keyIdx++} className="mt-4 mb-1.5 font-display text-[15.5px] font-semibold text-white">
                {renderInlineMarkdown(h3[1])}
              </h3>,
            );
            i++;
            continue;
          }

          const h2 = trimmed.match(/^##\s+(.+)$/);
          if (h2) {
            out.push(
              <h2 key={keyIdx++} className="mt-5 mb-2 font-display text-[17px] font-semibold tracking-tight text-white">
                {renderInlineMarkdown(h2[1])}
              </h2>,
            );
            i++;
            continue;
          }

          const h1 = trimmed.match(/^#\s+(.+)$/);
          if (h1) {
            out.push(
              <h1 key={keyIdx++} className="mt-5 mb-2 font-display text-[19px] font-semibold tracking-tight text-white">
                {renderInlineMarkdown(h1[1])}
              </h1>,
            );
            i++;
            continue;
          }

          // Bullet list items
          if (/^[-*•]\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
              items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
              i++;
            }
            out.push(
              <ul
                key={keyIdx++}
                className={`my-2 space-y-1.5 pl-4 break-words text-[#D4D4DC] ${compact ? 'text-[13.5px]' : 'text-[14px]'}`}
              >
                {items.map((it, ii) => (
                  <li key={ii} className="list-disc leading-relaxed marker:text-[#FF5516]">
                    {renderInlineMarkdown(it)}
                  </li>
                ))}
              </ul>,
            );
            continue;
          }

          // Ordered list items
          if (/^\d+\.\s+/.test(trimmed)) {
            const items: string[] = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
              items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
              i++;
            }
            out.push(
              <ol
                key={keyIdx++}
                className={`my-2 space-y-1.5 pl-5 break-words text-[#D4D4DC] ${compact ? 'text-[13.5px]' : 'text-[14px]'}`}
              >
                {items.map((it, ii) => (
                  <li key={ii} className="list-decimal leading-relaxed marker:text-[#8E8E98]">
                    {renderInlineMarkdown(it)}
                  </li>
                ))}
              </ol>,
            );
            continue;
          }

          // Paragraph
          out.push(
            <p key={keyIdx++} className={`my-2 break-words leading-relaxed text-[#E4E4EA] ${compact ? 'text-[13.5px]' : 'text-[14px]'}`}>
              {renderInlineMarkdown(trimmed)}
            </p>,
          );
          i++;
        }
      }

      return out;
    }, [markdown, onLoadQasmToComposer, compact]);

    return <>{elements}</>;
  },
);

MarkdownRenderer.displayName = 'MarkdownRenderer';

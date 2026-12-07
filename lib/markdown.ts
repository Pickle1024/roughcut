const CODE_PLACEHOLDER_PREFIX = "\u0000RC";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (/^(https?:\/\/|mailto:|\/|#|\.\/)/i.test(href)) return href;
  return null;
}

function inlineHtml(escaped: string): string {
  const codes: string[] = [];
  let out = escaped.replace(/`([^`]+)`/g, (_, code: string) => {
    codes.push(code);
    return `${CODE_PLACEHOLDER_PREFIX}${codes.length - 1}\u0000`;
  });

  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt: string, src: string) => {
    if (!safeHref(src)) return _;
    return `<img src="${src}" alt="${alt}">`;
  });

  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text: string, href: string) => {
    const safe = safeHref(href);
    if (!safe) return _;
    return `<a href="${safe}">${text}</a>`;
  });

  out = out
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "<em>$1</em>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>");

  return out.replace(
    new RegExp(`${CODE_PLACEHOLDER_PREFIX}(\\d+)\\u0000`, "g"),
    (_, i: string) => `<code>${codes[Number(i)]}</code>`
  );
}

type ListLevel = { indent: number; ordered: boolean; start: number; items: string[] };

function closeList(stack: ListLevel[], html: string[]): void {
  while (stack.length) {
    const level = stack.pop() as ListLevel;
    const tag = level.ordered ? "ol" : "ul";
    const startAttr = level.ordered && level.start !== 1 ? ` start="${level.start}"` : "";
    html.push(`<${tag}${startAttr}>${level.items.map((li) => `<li>${li}</li>`).join("")}</${tag}>`);
  }
}

function blockHtml(lines: string[], html: string[]): void {
  let i = 0;
  const listStack: ListLevel[] = [];

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) {
      closeList(listStack, html);
      i++;
      continue;
    }

    const fence = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/.exec(line);
    if (fence) {
      closeList(listStack, html);
      const marker = fence[1][0].repeat(3);
      const lang = escapeHtml(fence[2].trim());
      const cls = lang ? ` class="language-${lang}"` : "";
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^ {0,3}${marker}`).test(lines[i])) {
        body.push(lines[i]);
        i++;
      }
      i++;
      html.push(`<pre><code${cls}>${body.join("\n")}</code></pre>`);
      continue;
    }

    const heading = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      closeList(listStack, html);
      const level = heading[1].length;
      html.push(`<h${level}>${inlineHtml(heading[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      closeList(listStack, html);
      html.push("<hr>");
      i++;
      continue;
    }

    if (/^ {0,3}>/.test(line)) {
      closeList(listStack, html);
      const quoted: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) {
        quoted.push(lines[i].replace(/^ {0,3}>\s?/, ""));
        i++;
      }
      const inner: string[] = [];
      blockHtml(quoted, inner);
      html.push(`<blockquote>${inner.join("\n")}</blockquote>`);
      continue;
    }

    const item = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(line);
    if (item) {
      const indent = item[1].replace(/\t/g, "  ").length;
      const ordered = /\d/.test(item[2][0]);
      const start = ordered ? parseInt(item[2], 10) : 1;

      while (listStack.length && indent < listStack[listStack.length - 1].indent) {
        const level = listStack.pop() as ListLevel;
        const tag = level.ordered ? "ol" : "ul";
        const startAttr = level.ordered && level.start !== 1 ? ` start="${level.start}"` : "";
        html.push(`<${tag}${startAttr}>${level.items.map((li) => `<li>${li}</li>`).join("")}</${tag}>`);
      }
      const top = listStack[listStack.length - 1];
      if (!top || indent > top.indent || top.ordered !== ordered) {
        listStack.push({ indent, ordered, start, items: [inlineHtml(item[3])] });
      } else {
        top.items.push(inlineHtml(item[3]));
      }
      i++;
      continue;
    }

    closeList(listStack, html);
    const para: string[] = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^ {0,3}(#{1,6}\s|>|(?:[-*+]|\d{1,9}[.)])\s|(`{3,}|~{3,}))/.test(lines[i]) &&
      !/^ {0,3}([-*_])(?:\s*\1){2,}\s*$/.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    html.push(`<p>${para.map(inlineHtml).join("<br>")}</p>`);
  }
  closeList(listStack, html);
}

export function markdownToBodyHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const escaped = normalized.split("\n").map(escapeHtml);
  const html: string[] = [];
  blockHtml(escaped, html);
  return html.join("\n");
}

export function markdownToHtmlDocument(markdown: string, title: string): string {
  const body = markdownToBodyHtml(markdown);
  const safeTitle = escapeHtml(title).slice(0, 200);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827;
    margin: 0 auto; padding: 32px 24px 96px; max-width: 760px; line-height: 1.65; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.6em 0 0.6em; }
  h1 { font-size: 1.9em; margin-top: 0.2em; }
  h2 { font-size: 1.4em; }
  h3 { font-size: 1.15em; }
  p { margin: 0.6em 0; }
  ul, ol { margin: 0.6em 0; padding-left: 1.6em; }
  li { margin: 0.25em 0; }
  blockquote { margin: 0.8em 0; padding: 0.2em 1em; border-left: 3px solid #d1d5db; color: #4b5563; }
  pre { background: #f3f4f6; border-radius: 8px; padding: 12px 14px; overflow-x: auto; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }
  p code, li code { background: #f3f4f6; border-radius: 4px; padding: 1px 5px; }
  img { max-width: 100%; }
  hr { border: 0; border-top: 1px solid #e5e7eb; margin: 1.6em 0; }
  a { color: #2563eb; }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

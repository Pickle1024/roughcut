export type LinkCheckResult = {
  blocked: string[];
  warnings: string[];
};

const FONT_HOST_RE =
  /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com|typekit\.com|typekit\.net|fonts\.adobe\.com|onlinewebfonts\.com|fontlibrary\.org|cdnfonts\.com|fontspace\.com)$/i;

function attrValue(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? "").trim();
}

function isExternalUrl(url: string): boolean {
  return /^(?:https?:)?\/\//i.test(url) || !/^(?:data:|#|about:|blob:|javascript:|mailto:)/i.test(url);
}

function isFontUrl(url: string): boolean {
  const host = /^https?:\/\/([^/?#]+)/i.exec(url)?.[1] ?? /^\/\/([^/?#]+)/.exec(url)?.[1];
  if (!host) return /font/i.test(url);
  return FONT_HOST_RE.test(host) || /^fonts\./i.test(host);
}

function collect(tagRe: RegExp, html: string, pick: (tag: string) => string[]): string[] {
  const urls: string[] = [];
  for (const match of html.matchAll(tagRe)) {
    urls.push(...pick(match[0]));
  }
  return urls;
}

function srcsetUrls(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, " ");
}

function cssUrlReferences(css: string): { imports: string[]; urls: string[]; fontUrls: string[] } {
  const imports: string[] = [];
  const fontUrls: string[] = [];
  const otherUrls: string[] = [];

  for (const m of css.matchAll(/@font-face\s*{[^}]*}/gi)) {
    for (const u of m[0].matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      fontUrls.push(u[2].trim());
    }
  }
  const cssWithoutFontFace = css.replace(/@font-face\s*{[^}]*}/gi, " ");

  for (const m of cssWithoutFontFace.matchAll(
    /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)[^;]*;/gi
  )) {
    imports.push((m[2] ?? m[4]).trim());
  }

  for (const m of cssWithoutFontFace.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
    otherUrls.push(m[2].trim());
  }
  return { imports, urls: otherUrls, fontUrls };
}

export function checkExternalLinks(html: string): LinkCheckResult {
  const blocked: string[] = [];
  const warnings: string[] = [];

  const push = (list: string[], url: string) => {
    if (url) list.push(url);
  };

  for (const tag of collect(/<(?:img|source|video|audio|track)\b[^>]*>/gi, html, (t) => [t])) {
    push(blocked, attrValue(tag, "src") ?? "");
    const srcset = attrValue(tag, "srcset");
    if (srcset) for (const u of srcsetUrls(srcset)) push(blocked, u);
    if (/^<video\b/i.test(tag)) push(blocked, attrValue(tag, "poster") ?? "");
  }

  for (const tag of collect(/<script\b[^>]*>/gi, html, (t) => [t])) {
    push(blocked, attrValue(tag, "src") ?? "");
  }

  for (const tag of collect(/<link\b[^>]*>/gi, html, (t) => [t])) {
    const rel = (attrValue(tag, "rel") ?? "").toLowerCase();
    const href = attrValue(tag, "href") ?? "";
    if (!href) continue;
    if (rel.split(/\s+/).includes("stylesheet")) {
      push(isFontUrl(href) ? warnings : blocked, href);
    } else if (rel.split(/\s+/).includes("preload") && attrValue(tag, "as")?.toLowerCase() === "font") {
      push(warnings, href);
    }
  }

  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = stripCssComments(m[1]);
    const { imports, urls, fontUrls } = cssUrlReferences(css);
    for (const u of imports) push(blocked, u);
    for (const u of urls) if (isExternalUrl(u)) push(blocked, u);
    for (const u of fontUrls) if (isExternalUrl(u)) push(warnings, u);
  }

  for (const tag of collect(/<[a-z][a-z0-9]*\b[^>]*\bstyle\s*=\s*("[^"]*"|'[^']*')[^>]*>/gi, html, (t) => [t])) {
    const style = attrValue(tag, "style") ?? "";
    for (const m of stripCssComments(style).matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
      if (isExternalUrl(m[2].trim())) push(blocked, m[2].trim());
    }
  }

  const external = (list: string[]) =>
    [...new Set(list.filter((u) => u && isExternalUrl(u)))].sort((a, b) => a.localeCompare(b)).slice(0, 100);

  return { blocked: external(blocked), warnings: external(warnings) };
}

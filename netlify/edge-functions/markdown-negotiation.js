// Serves the build-time `<route>.md` at the page URL when the Accept header
// prefers text/markdown (browsers never send it), and handles `.md` URLs.
// Every Markdown response carries a canonical Link header to its HTML page.

const PRODUCTION_URL = "https://docs.absmartly.com";
const PREVIEW_CONTEXTS = ["deploy-preview", "branch-deploy"];

// Origin for canonical links: the deploy's own origin on deploy previews and
// branch deploys (matching the build's siteConfig.url, see plugins/site-url.js),
// production otherwise. The build-time CONTEXT/DEPLOY_PRIME_URL variables are
// not always visible to edge functions at runtime, so the edge context's deploy
// context (with the request's origin) is the fallback. The Netlify global is
// absent outside Netlify (tests).
export function siteOrigin(context, requestOrigin) {
  if (typeof Netlify !== "undefined") {
    const prime = Netlify.env.get("DEPLOY_PRIME_URL");
    if (PREVIEW_CONTEXTS.includes(Netlify.env.get("CONTEXT")) && prime) {
      return prime.replace(/\/+$/, "");
    }
  }
  if (requestOrigin && PREVIEW_CONTEXTS.includes(context?.deploy?.context)) return requestOrigin;
  return PRODUCTION_URL;
}

export function parseAccept(header) {
  return (header || "")
    .split(",")
    .map((part) => {
      const [type, ...params] = part.trim().toLowerCase().split(";");
      const q = params
        .map((p) => p.trim())
        .find((p) => p.startsWith("q="));
      const qValue = q ? Number.parseFloat(q.slice(2)) : 1;
      return { type: type.trim(), q: Number.isNaN(qValue) ? 0 : qValue };
    })
    .filter((entry) => entry.type);
}

// True when text/markdown is explicitly accepted and preferred at least as much
// as text/html. Wildcards alone never select Markdown.
export function prefersMarkdown(acceptHeader) {
  const entries = parseAccept(acceptHeader);
  const qFor = (type) => {
    const hit = entries.find((e) => e.type === type);
    return hit ? hit.q : undefined;
  };
  const md = qFor("text/markdown") ?? qFor("text/x-markdown");
  if (!md) return false;
  const html = qFor("text/html") ?? 0;
  return md >= html;
}

// "/docs/foo/" -> "/docs/foo.md". Returns null for paths that are not pages.
export function markdownPathFor(pathname) {
  let path = pathname.replace(/\/index\.html$/, "").replace(/\.html$/, "");
  path = path.replace(/\/+$/, "");
  if (!path) return null; // site root has no Markdown version
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (last.includes(".")) return null; // asset or file with an extension
  return `${path}.md`;
}

export function appendVary(headers) {
  const vary = headers.get("Vary");
  const tokens = (vary || "").split(",").map((t) => t.trim().toLowerCase());
  if (!tokens.includes("accept") && !tokens.includes("*")) {
    headers.set("Vary", vary ? `${vary}, Accept` : "Accept");
  }
}

// Canonical Markdown path for a URL that already asks for Markdown by
// extension: "/docs/foo/index.md", "/docs/foo/.md", "/docs/foo.md/" all map
// to "/docs/foo.md". Returns null when the path is not a .md request.
export function canonicalMarkdownPath(pathname) {
  const m = pathname.match(/^(.*?)(?:\/index)?\/?\.md\/?$/);
  if (!m) return null;
  const base = m[1].replace(/\/+$/, "");
  return base ? `${base}.md` : null;
}

// "/docs/foo.md" -> "/docs/foo/" (the site uses trailing-slash page URLs).
export function htmlPathForMarkdown(mdPath) {
  return mdPath.replace(/\.md$/, "/");
}

// Points search engines at the HTML page instead of its Markdown copy.
function setCanonicalLink(headers, mdPath, origin) {
  headers.append("Link", `<${origin}${htmlPathForMarkdown(mdPath)}>; rel="canonical"`);
}

function withHeaders(response, edit) {
  const headers = new Headers(response.headers);
  edit(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// Handles explicit `.md` URLs. The static file is served directly when it
// exists; otherwise normalise odd spellings and follow page redirects (e.g.
// renamed sections in _redirects) to the Markdown of the target page.
async function handleMarkdownUrl(request, context, url) {
  const canonical = canonicalMarkdownPath(url.pathname);
  if (!canonical) {
    // "/index.md" or "/.md": the landing page has no Markdown; send the index.
    return Response.redirect(new URL("/llms.txt", url.origin), 302);
  }
  if (canonical !== url.pathname) {
    return Response.redirect(new URL(canonical + url.search, url.origin), 301);
  }

  const response = await context.next();
  if (response.ok) {
    return withHeaders(response, (h) => setCanonicalLink(h, canonical, siteOrigin(context, url.origin)));
  }

  // A splat in _redirects can match the .md URL before a page-specific rule,
  // so follow the redirect of the HTML page URL instead.
  const pagePath = canonical.replace(/\.md$/, "");
  for (const candidate of [pagePath, `${pagePath}/`]) {
    let probe;
    try {
      probe = await fetch(new URL(candidate, url.origin), { redirect: "manual" });
    } catch (err) {
      console.warn(`markdown-negotiation: probe ${candidate} failed: ${err}`);
      continue;
    }
    const location = probe.headers.get("location");
    if (probe.status >= 300 && probe.status < 400 && location) {
      const target = new URL(location, url.origin);
      const targetMd = target.origin === url.origin && markdownPathFor(target.pathname);
      if (targetMd && targetMd !== canonical) {
        return Response.redirect(new URL(targetMd, url.origin), probe.status === 301 ? 301 : 302);
      }
    }
  }
  return response;
}

// Returns { response, path } with the path of the Markdown actually served
// (after redirects), or null on any failure so the caller falls back to HTML.
async function fetchMarkdown(mdPath, origin) {
  try {
    const res = await fetch(new URL(mdPath, origin), { headers: { accept: "text/markdown" } });
    const finalUrl = res.redirected ? new URL(res.url) : new URL(mdPath, origin);
    const path = finalUrl.pathname;
    if (res.ok && finalUrl.origin === origin && path.endsWith(".md")) return { response: res, path };
    console.warn(`markdown-negotiation: ${mdPath} returned ${res.status} from ${finalUrl}; serving HTML`);
  } catch (err) {
    console.warn(`markdown-negotiation: fetching ${mdPath} failed: ${err}; serving HTML`);
  }
  return null;
}

export default async function handler(request, context) {
  const url = new URL(request.url);
  if (/\.md\/?$/.test(url.pathname)) {
    return handleMarkdownUrl(request, context, url);
  }
  const mdPath = markdownPathFor(url.pathname);

  if (mdPath && prefersMarkdown(request.headers.get("accept"))) {
    const markdown = await fetchMarkdown(mdPath, url.origin);
    if (markdown) {
      const headers = new Headers(markdown.response.headers);
      // fetch() hands back a decoded body; the upstream encoding/length no
      // longer describe it.
      headers.delete("Content-Encoding");
      headers.delete("Content-Length");
      headers.set("Content-Type", "text/markdown; charset=utf-8");
      headers.set("Content-Location", markdown.path);
      // The .md response passed through this function and already has its canonical.
      headers.delete("Link");
      setCanonicalLink(headers, markdown.path, siteOrigin(context, url.origin));
      appendVary(headers);
      return new Response(markdown.response.body, { status: 200, headers });
    }
    // No Markdown version (e.g. landing page): fall through to HTML.
  }

  const response = await context.next();
  const contentType = response.headers.get("content-type") || "";
  if (mdPath && contentType.includes("text/html")) {
    return withHeaders(response, (headers) => {
      appendVary(headers);
      if (response.ok) {
        headers.append("Link", `<${mdPath}>; rel="alternate"; type="text/markdown"`);
      }
    });
  }
  return response;
}

export const config = {
  path: ["/docs/*", "/index.md", "/.md"],
  excludedPath: ["/docs/*.json"],
};

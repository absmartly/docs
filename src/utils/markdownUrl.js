import { SITE_URL } from "../../plugins/llms-markdown/pointer";

// Absolute URL of a docs page's Markdown version (generated at build time by
// the llms-txt plugin). The permalink's percent-encoding is kept as given.
export function pageUrlFor(permalink) {
  return `${SITE_URL}${permalink.replace(/\/+$/, "")}`;
}

export function markdownUrlFor(permalink) {
  return `${pageUrlFor(permalink)}.md`;
}

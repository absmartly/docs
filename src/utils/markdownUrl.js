import { SITE_URL, encodeUrlPath } from "../../plugins/llms-markdown/pointer";

// Absolute URL of a docs page (and of its Markdown version, generated at build
// time by the llms-txt plugin), percent-encoded: some permalinks contain spaces.
export function pageUrlFor(permalink) {
  return encodeUrlPath(`${SITE_URL}${permalink.replace(/\/+$/, "")}`);
}

export function markdownUrlFor(permalink) {
  return `${pageUrlFor(permalink)}.md`;
}

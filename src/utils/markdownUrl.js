import { encodeUrlPath } from "../../plugins/llms-markdown/pointer";

// Absolute URL of a docs page (and of its Markdown version, generated at build
// time by the llms-txt plugin), percent-encoded: some permalinks contain spaces.
// `siteUrl` is siteConfig.url (the deploy's own origin on Netlify previews).
export function pageUrlFor(permalink, siteUrl) {
  return encodeUrlPath(`${siteUrl}${permalink.replace(/\/+$/, "")}`);
}

export function markdownUrlFor(permalink, siteUrl) {
  return `${pageUrlFor(permalink, siteUrl)}.md`;
}

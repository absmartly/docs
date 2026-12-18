import { encodeUrlPath } from "../../plugins/llms-markdown/pointer";

export function pageUrlFor(permalink, siteUrl) {
  return encodeUrlPath(`${siteUrl}${permalink.replace(/\/+$/, "")}`);
}

export function markdownUrlFor(permalink, siteUrl) {
  return `${pageUrlFor(permalink, siteUrl)}.md`;
}

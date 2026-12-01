import React from "react";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import { pointerParts } from "../../../plugins/llms-markdown/pointer";
import { pageUrlFor } from "../../utils/markdownUrl";
import styles from "./styles.module.css";

// Line hidden from sighted and screen-reader users that points HTML-reading agents at the page's Markdown
// version and the llms.txt index. A div (not a p) so Algolia does not index it.
// The `agent-pointer` class is the hook rehype-docusaurus-cleanup uses to turn
// it into the Markdown pointer blockquote.
export default function AgentPointer() {
  const { metadata } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  const p = pointerParts(pageUrlFor(metadata.permalink, siteConfig.url), siteConfig.url);
  return (
    <div className={`agent-pointer ${styles.srOnly}`} aria-hidden="true">
      {p.before}
      <a href={p.markdownUrl} tabIndex={-1}>{p.markdownUrl}</a>
      {p.between}
      <a href={p.llmsUrl} tabIndex={-1}>{p.llmsUrl}</a>
      {p.after}
    </div>
  );
}

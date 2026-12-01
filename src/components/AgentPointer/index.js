import React from "react";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import { pointerParts } from "../../../plugins/llms-markdown/pointer";
import { pageUrlFor } from "../../utils/markdownUrl";
import styles from "./styles.module.css";

export default function AgentPointer() {
  const { metadata } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  const pointer = pointerParts(pageUrlFor(metadata.permalink, siteConfig.url), siteConfig.url);
  return (
    <div className={`agent-pointer ${styles.srOnly}`} aria-hidden="true">
      {pointer.before}
      <a href={pointer.markdownUrl} tabIndex={-1}>{pointer.markdownUrl}</a>
      {pointer.between}
      <a href={pointer.llmsUrl} tabIndex={-1}>{pointer.llmsUrl}</a>
      {pointer.after}
    </div>
  );
}

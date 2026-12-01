import React, { useCallback, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import { markdownUrlFor } from "../../utils/markdownUrl";
import { copyMarkdown } from "../../utils/copyMarkdown";
import styles from "./styles.module.css";

// "Copy page" dropdown: copies the page's Markdown or opens it in an assistant.
// Built from divs/buttons/anchors (no ul/li) so Algolia's `li` selector skips it;
// the `page-ai-actions` class is the hook rehype-docusaurus-cleanup uses to drop
// it from the Markdown conversion. window/navigator are only used in handlers.
export default function PageAiActions() {
  const { metadata, frontMatter } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  // API endpoint pages span the content column and the API explorer, so a right
  // float would land beyond the explorer: keep the menu above the title instead.
  const inline = Boolean(frontMatter.api);
  const mdUrl = markdownUrlFor(metadata.permalink, siteConfig.url);
  const prompt = encodeURIComponent(`Read ${mdUrl} and help me with questions about it.`);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | copied | failed
  const rootRef = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        rootRef.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("touchstart", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("touchstart", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(async () => {
    let next = "copied";
    try {
      await copyMarkdown(`${metadata.permalink.replace(/\/+$/, "")}.md`); // same-origin copy
    } catch (e) {
      next = "failed";
    }
    setStatus(next);
    clearTimeout(timer.current);
    if (next === "copied") {
      timer.current = setTimeout(() => {
        setStatus("idle");
        setOpen(false);
      }, 2000);
    }
  }, [metadata.permalink]);

  const onMenuKeyDown = (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...rootRef.current.querySelectorAll('[role="menuitem"]')];
    const i = items.indexOf(document.activeElement);
    const d = e.key === "ArrowDown" ? 1 : -1;
    items[(i + d + items.length) % items.length]?.focus();
  };

  const itemClass = clsx("dropdown__link", styles.item);
  const ext = { target: "_blank", rel: "noopener noreferrer", role: "menuitem", className: itemClass };

  return (
    <div
      ref={rootRef}
      className={clsx("page-ai-actions", "dropdown", styles.root, inline && styles.inline, open ? "dropdown--show" : styles.closed)}
    >
      <button
        type="button"
        className={clsx(styles.trigger)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setStatus("idle");
          setOpen((o) => !o);
        }}
      >
        Copy page
        <svg className={styles.caret} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      <div className={clsx("dropdown__menu", styles.menu)} role="menu" onKeyDown={onMenuKeyDown}>
        <button type="button" role="menuitem" className={itemClass} onClick={copy}>
          {status === "copied" ? "Copied" : status === "failed" ? "Couldn't copy" : "Copy page as Markdown"}
        </button>
        {status === "failed" && (
          <div className={styles.note} role="status">
            Copy the link instead: <a href={mdUrl}>{mdUrl}</a>
          </div>
        )}
        <a {...ext} href={mdUrl}>
          View as Markdown
        </a>
        <a {...ext} href={`https://claude.ai/new?q=${prompt}`}>
          Open in Claude
        </a>
        <a {...ext} href={`https://chatgpt.com/?q=${prompt}`}>
          Open in ChatGPT
        </a>
      </div>
    </div>
  );
}

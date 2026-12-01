import React, { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import { markdownUrlFor } from "../../utils/markdownUrl";
import { copyMarkdown } from "../../utils/copyMarkdown";
import styles from "./styles.module.css";

const copyLabels = {
  idle: "Copy page as Markdown",
  copied: "Copied",
  failed: "Couldn't copy",
};

// "Copy page" dropdown: copies the page's Markdown or opens it in an assistant.
// Built from divs/buttons/anchors (no ul/li) so Algolia's `li` selector skips it;
// the `page-ai-actions` class is the hook rehype-docusaurus-cleanup uses to drop
// it from the Markdown conversion. window/navigator are only used in handlers.
export default function PageAiActions() {
  const { metadata, frontMatter } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  // API endpoint pages span the content column and the API explorer, so a right
  // float would land beyond the explorer: keep the menu above the title instead.
  const isInline = Boolean(frontMatter.api);
  const mdUrl = markdownUrlFor(metadata.permalink, siteConfig.url);
  const prompt = encodeURIComponent(`Read ${mdUrl} and help me with questions about it.`);
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | copied | failed
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const closeTimer = useRef(null);
  const shouldFocusFirstItem = useRef(false);

  useEffect(
    function closeOnOutsidePointerOrEscape() {
      if (!isOpen) return undefined;
      const closeOnOutsidePointer = (event) => {
        if (rootRef.current && !rootRef.current.contains(event.target)) setIsOpen(false);
      };
      const closeOnEscape = (event) => {
        if (event.key === "Escape") {
          setIsOpen(false);
          triggerRef.current?.focus();
        }
      };
      const closeOnPageBlur = () => setIsOpen(false);
      document.addEventListener("mousedown", closeOnOutsidePointer);
      document.addEventListener("touchstart", closeOnOutsidePointer);
      document.addEventListener("keydown", closeOnEscape);
      window.addEventListener("blur", closeOnPageBlur);
      return () => {
        window.removeEventListener("blur", closeOnPageBlur);
        document.removeEventListener("mousedown", closeOnOutsidePointer);
        document.removeEventListener("touchstart", closeOnOutsidePointer);
        document.removeEventListener("keydown", closeOnEscape);
      };
    },
    [isOpen],
  );

  useEffect(function focusFirstItemAfterKeyboardOpen() {
    if (isOpen && shouldFocusFirstItem.current) {
      rootRef.current.querySelector('[role="menuitem"]')?.focus();
    }
    shouldFocusFirstItem.current = false;
  }, [isOpen]);

  useEffect(function clearStatusOnClose() {
    if (!isOpen) setStatus("idle");
  }, [isOpen]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const itemClass = clsx("dropdown__link", styles.item);
  const externalLink = { target: "_blank", rel: "noopener noreferrer", role: "menuitem", className: itemClass };

  return (
    <div
      ref={rootRef}
      className={clsx("page-ai-actions", "dropdown", styles.root, isInline && styles.inline, isOpen && "dropdown--show")}
      onBlur={(event) => {
        if (event.relatedTarget && !rootRef.current.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onKeyDown={(event) => {
          const opensMenu = event.key === "ArrowDown" || (event.key === "Enter" && !isOpen);
          if (!opensMenu) return;
          event.preventDefault();
          clearTimeout(closeTimer.current);
          shouldFocusFirstItem.current = true;
          setStatus("idle");
          setIsOpen(true);
        }}
        onClick={() => {
          clearTimeout(closeTimer.current);
          setStatus("idle");
          setIsOpen((wasOpen) => !wasOpen);
        }}
      >
        Copy page
        <svg className={styles.caret} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
      <div className={clsx("dropdown__menu", styles.menu)}>
        <div
          role="menu"
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            const items = [...rootRef.current.querySelectorAll('[role="menuitem"]')];
            const step = event.key === "ArrowDown" ? 1 : -1;
            const current = items.indexOf(document.activeElement);
            items[(current + step + items.length) % items.length]?.focus();
          }}
        >
          <button
            type="button"
            role="menuitem"
            className={itemClass}
            onClick={async () => {
              let result = "copied";
              try {
                await copyMarkdown(`${metadata.permalink.replace(/\/+$/, "")}.md`); // same-origin copy
              } catch (error) {
                result = "failed";
              }
              setStatus(result);
              clearTimeout(closeTimer.current);
              if (result === "copied") {
                closeTimer.current = setTimeout(() => {
                  setStatus("idle");
                  if (rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
                  setIsOpen(false);
                }, 2000);
              }
            }}
          >
            {copyLabels[status]}
          </button>
          <a {...externalLink} href={mdUrl}>
            View as Markdown
          </a>
          <a {...externalLink} href={`https://claude.ai/new?q=${prompt}`}>
            Open in Claude
          </a>
          <a {...externalLink} href={`https://chatgpt.com/?q=${prompt}`}>
            Open in ChatGPT
          </a>
        </div>
        <div className={styles.note} role="status">
          {status === "failed" && (
            <>
              Copy the link instead: <a href={mdUrl}>{mdUrl}</a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

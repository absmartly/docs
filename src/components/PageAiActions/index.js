import React, { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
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

export default function PageAiActions() {
  const { metadata, frontMatter } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  const isInline = Boolean(frontMatter.api);
  const mdUrl = markdownUrlFor(metadata.permalink, siteConfig.url);
  const prompt = encodeURIComponent(`Read ${mdUrl} and help me with questions about it.`);
  const [isOpen, setIsOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState("idle");
  // A closed menu shows no result, so a stale one never lingers in the live region.
  const status = isOpen ? copyStatus : "idle";
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const closeTimer = useRef(null);
  const triggerId = useId();
  const firstItem = () => rootRef.current.querySelector('[role="menuitem"]');

  function openMenu({ focusFirstItem }) {
    clearTimeout(closeTimer.current);
    setCopyStatus("idle");
    if (!focusFirstItem) {
      setIsOpen(true);
      return;
    }
    // Commit the open menu now, so its first item can take focus in this same handler.
    flushSync(() => setIsOpen(true));
    firstItem()?.focus();
  }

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

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const itemClass = clsx("dropdown__link", styles.item);
  const menuItem = { role: "menuitem", tabIndex: -1, className: itemClass };
  const externalLink = { ...menuItem, target: "_blank", rel: "noopener noreferrer" };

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
        id={triggerId}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onKeyDown={(event) => {
          const isActivation = event.key === "Enter" || event.key === " ";
          if (event.key !== "ArrowDown" && !isActivation) return;
          event.preventDefault();
          if (isActivation && isOpen) {
            setIsOpen(false);
          } else if (isOpen) {
            firstItem()?.focus();
          } else {
            openMenu({ focusFirstItem: true });
          }
        }}
        onKeyUp={(event) => {
          if (event.key === " ") event.preventDefault();
        }}
        onClick={() => {
          if (isOpen) setIsOpen(false);
          else openMenu({ focusFirstItem: false });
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
          aria-labelledby={triggerId}
          onKeyDown={(event) => {
            if (event.key === "Tab") {
              if (status !== "failed" || event.shiftKey) setIsOpen(false);
              return;
            }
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
            {...menuItem}
            onClick={async () => {
              let result = "copied";
              try {
                await copyMarkdown(`${metadata.permalink.replace(/\/+$/, "")}.md`);
              } catch {
                result = "failed";
              }
              setCopyStatus(result);
              clearTimeout(closeTimer.current);
              if (result === "copied") {
                closeTimer.current = setTimeout(() => {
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

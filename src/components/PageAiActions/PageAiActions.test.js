import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body></body>", { url: "https://docs.example.com/docs/page" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
for (const name of ["HTMLElement", "Node", "MutationObserver", "getComputedStyle"]) {
  globalThis[name] = dom.window[name];
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.docusaurusMock = {
  context: { siteConfig: { url: "https://docs.example.com" } },
  doc: { metadata: { permalink: "/docs/page" }, frontMatter: {} },
};

const { act, cleanup, render, screen } = await import("@testing-library/react");
const { default: userEvent } = await import("@testing-library/user-event");
const { default: PageAiActions } = await import("./index.js");

function stubCopy({ succeeds }) {
  dom.window.fetch = async () => ({ ok: succeeds, status: succeeds ? 200 : 500, text: async () => "# Page" });
  Object.defineProperty(dom.window.navigator, "clipboard", {
    value: { writeText: async () => {} },
    configurable: true,
  });
}

// Runs only the menu's 2 s close timer by hand; every other timer stays real.
function controlCloseTimer() {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const pending = new Map();
  let nextId = 0;
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay !== 2000) return realSetTimeout(callback, delay, ...args);
    pending.set(++nextId, callback);
    return nextId;
  };
  globalThis.clearTimeout = (id) => {
    if (!pending.delete(id)) realClearTimeout(id);
  };
  return {
    fire: () => act(() => [...pending.values()].forEach((callback) => callback())),
    restore: () => {
      globalThis.setTimeout = realSetTimeout;
      globalThis.clearTimeout = realClearTimeout;
    },
  };
}

function renderMenu() {
  const user = userEvent.setup({ delay: null });
  render(
    <>
      <PageAiActions />
      <button type="button">Outside</button>
    </>,
  );
  const trigger = screen.getByRole("button", { name: /Copy page$/ });
  const items = () => screen.getAllByRole("menuitem");
  return { user, trigger, items };
}

describe("PageAiActions", () => {
  let closeTimer;
  after(() => dom.window.close());
  beforeEach(() => stubCopy({ succeeds: true }));
  afterEach(() => {
    cleanup();
    closeTimer?.restore();
    closeTimer = undefined;
  });

  test("clicking the trigger opens the menu and clicking again closes it", async () => {
    const { user, trigger } = renderMenu();
    assert.equal(trigger.getAttribute("aria-expanded"), "false");

    await user.click(trigger);
    assert.equal(trigger.getAttribute("aria-expanded"), "true");

    await user.click(trigger);
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
  });

  test("Escape closes the menu and returns focus to the trigger", async () => {
    const { user, trigger, items } = renderMenu();
    await user.click(trigger);
    items()[0].focus();

    await user.keyboard("{Escape}");

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement, trigger);
  });

  for (const key of ["{ArrowDown}", "{Enter}"]) {
    test(`${key} on the trigger opens the menu and focuses the first item`, async () => {
      const { user, trigger, items } = renderMenu();
      trigger.focus();

      await user.keyboard(key);

      assert.equal(trigger.getAttribute("aria-expanded"), "true");
      assert.equal(document.activeElement, items()[0]);
    });
  }

  test("tabbing out of the menu closes it", async () => {
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    items().at(-1).focus();

    await user.tab();

    assert.equal(document.activeElement, screen.getByRole("button", { name: "Outside" }));
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
  });

  test("a successful copy shows Copied", async () => {
    const { user, trigger } = renderMenu();
    await user.click(trigger);

    await user.click(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));

    assert.ok(screen.getByRole("menuitem", { name: "Copied" }));
  });

  test("a failed copy offers the link in a live region outside the menu", async () => {
    stubCopy({ succeeds: false });
    const { user, trigger } = renderMenu();
    const note = screen.getByRole("status");
    assert.equal(note.textContent, "");
    assert.equal(note.closest('[role="menu"]'), null);
    await user.click(trigger);

    await user.click(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));

    assert.ok(screen.getByRole("menuitem", { name: "Couldn't copy" }));
    assert.equal(screen.getByRole("status"), note);
    assert.match(note.textContent, /Copy the link instead/);
    assert.equal(note.querySelector("a").getAttribute("href"), "https://docs.example.com/docs/page.md");

    await user.click(trigger);
    assert.equal(note.textContent, "");
  });

  test("the page losing focus closes the menu", async () => {
    const { user, trigger } = renderMenu();
    await user.click(trigger);

    act(() => {
      window.dispatchEvent(new window.Event("blur"));
    });

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
  });

  test("reopening within 2 s of a copy keeps the menu open", async () => {
    closeTimer = controlCloseTimer();
    const { user, trigger } = renderMenu();
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));

    await user.click(trigger);
    await user.click(trigger);
    closeTimer.fire();

    assert.equal(trigger.getAttribute("aria-expanded"), "true");
  });

  test("after a keyboard copy the timer closes the menu with focus back on the trigger", async () => {
    closeTimer = controlCloseTimer();
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    assert.equal(document.activeElement, items()[0]);

    await user.keyboard("{Enter}");
    closeTimer.fire();

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(document.activeElement, trigger);
  });
});

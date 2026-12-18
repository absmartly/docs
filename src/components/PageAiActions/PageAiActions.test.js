import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, mock, test } from "node:test";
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

const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { default: userEvent } = await import("@testing-library/user-event");
const { default: PageAiActions } = await import("./index.js");

function stubCopy({ succeeds }) {
  dom.window.fetch = async () => ({ ok: succeeds, status: succeeds ? 200 : 500, text: async () => "# Page" });
  Object.defineProperty(dom.window.navigator, "clipboard", {
    value: { writeText: async () => {} },
    configurable: true,
  });
}

// user-event waits on real timers, so fireEvent drives the fake-timer steps.
async function copyWithFakeTimers(copyItem) {
  mock.timers.enable({ apis: ["setTimeout"] });
  await act(async () => fireEvent.click(copyItem));
  assert.equal(copyItem.textContent, "Copied");
}

const runTimersForAMinute = () => act(() => mock.timers.tick(60_000));

const describeElement = (el) => (el ? `<${el.tagName.toLowerCase()}> "${el.textContent}"` : String(el));

// assert.equal would inspect the jsdom nodes on failure, which never finishes.
function assertFocused(expected) {
  const actual = document.activeElement;
  assert.ok(actual === expected, `focus is on ${describeElement(actual)}, expected ${describeElement(expected)}`);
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
  after(() => dom.window.close());
  beforeEach(() => stubCopy({ succeeds: true }));
  afterEach(() => {
    cleanup();
    mock.timers.reset();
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
    assertFocused(trigger);
  });

  for (const key of ["{ArrowDown}", "{Enter}", "[Space]"]) {
    test(`${key} on the trigger opens the menu and focuses the first item once it is shown`, async () => {
      const { user, trigger, items } = renderMenu();
      // Browsers ignore focus() on an item while the menu is still hidden.
      const seen = [];
      items()[0].addEventListener("focus", () => {
        seen.push({
          expanded: trigger.getAttribute("aria-expanded"),
          shown: trigger.closest(".dropdown").classList.contains("dropdown--show"),
        });
      });
      trigger.focus();

      await user.keyboard(key);

      assert.equal(trigger.getAttribute("aria-expanded"), "true");
      assertFocused(items()[0]);
      assert.deepEqual(seen, [{ expanded: "true", shown: true }]);
    });
  }

  for (const key of ["{Enter}", "[Space]"]) {
    test(`${key} on the trigger of an open menu closes it`, async () => {
      const { user, trigger } = renderMenu();
      await user.click(trigger);

      await user.keyboard(key);

      assert.equal(trigger.getAttribute("aria-expanded"), "false");
      assertFocused(trigger);
    });
  }

  test("ArrowDown on the trigger of an open menu focuses the first item", async () => {
    const { user, trigger, items } = renderMenu();
    await user.click(trigger);
    assertFocused(trigger);

    await user.keyboard("{ArrowDown}");

    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assertFocused(items()[0]);
  });

  test("the menu is named by its trigger", () => {
    const { trigger } = renderMenu();
    const menu = document.querySelector('[role="menu"]');
    assert.ok(trigger.id);
    assert.equal(menu.getAttribute("aria-labelledby"), trigger.id);
  });

  test("the arrow keys move between items and wrap", async () => {
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");

    await user.keyboard("{ArrowDown}");
    assertFocused(items()[1]);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    assertFocused(items().at(-1));
    await user.keyboard("{ArrowDown}");
    assertFocused(items()[0]);
  });

  test("only the trigger is in the tab order; the items are reached with the arrow keys", () => {
    const { items } = renderMenu();
    for (const item of items()) assert.equal(item.getAttribute("tabindex"), "-1", item.textContent);
  });

  test("Tab from the first item closes the menu and moves past it", async () => {
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    assertFocused(items()[0]);

    await user.tab();

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assertFocused(screen.getByRole("button", { name: "Outside" }));
  });

  test("Shift+Tab from an item closes the menu and moves to the trigger", async () => {
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");

    await user.tab({ shift: true });

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assertFocused(trigger);
  });

  test("Space keyup on the trigger is cancelled", () => {
    const { trigger } = renderMenu();
    assert.equal(fireEvent.keyUp(trigger, { key: " " }), false);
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
    assert.ok(note.closest('[role="menu"]') === null);
    await user.click(trigger);

    await user.click(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));

    assert.ok(screen.getByRole("menuitem", { name: "Couldn't copy" }));
    assert.ok(screen.getByRole("status") === note);
    assert.match(note.textContent, /Copy the link instead/);
    assert.equal(note.querySelector("a").getAttribute("href"), "https://docs.example.com/docs/page.md");

    await user.click(trigger);
    assert.equal(note.textContent, "");
  });

  test("reopening by click after a failed copy starts from a fresh menu", async () => {
    stubCopy({ succeeds: false });
    const { user, trigger } = renderMenu();
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));
    await screen.findByRole("menuitem", { name: "Couldn't copy" });

    await user.click(trigger);
    await user.click(trigger);

    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.ok(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));
    assert.equal(screen.getByRole("status").textContent, "");
  });

  test("reopening by keyboard after a failed copy starts from a fresh menu", async () => {
    stubCopy({ succeeds: false });
    const { user, trigger } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}{Enter}");
    await screen.findByRole("menuitem", { name: "Couldn't copy" });

    await user.keyboard("{Escape}");
    await user.keyboard("{ArrowDown}");

    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.ok(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));
    assert.equal(screen.getByRole("status").textContent, "");
  });

  test("after a failed keyboard copy, Tab reaches the link in the live region and Tab again leaves the menu", async () => {
    stubCopy({ succeeds: false });
    const { user, trigger } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}{Enter}");
    await screen.findByRole("menuitem", { name: "Couldn't copy" });

    await user.tab();
    const link = screen.getByRole("status").querySelector("a");
    assert.equal(link?.getAttribute("href"), "https://docs.example.com/docs/page.md");
    assertFocused(link);
    assert.equal(trigger.getAttribute("aria-expanded"), "true");

    await user.tab();
    assertFocused(screen.getByRole("button", { name: "Outside" }));
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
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
    const { user, trigger } = renderMenu();
    await user.click(trigger);
    await copyWithFakeTimers(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));

    fireEvent.click(trigger);
    fireEvent.click(trigger);
    runTimersForAMinute();

    assert.equal(trigger.getAttribute("aria-expanded"), "true");
  });

  test("reopening with the keyboard within 2 s of a copy keeps the menu open", async () => {
    const { user, trigger } = renderMenu();
    await user.click(trigger);
    await copyWithFakeTimers(screen.getByRole("menuitem", { name: "Copy page as Markdown" }));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    runTimersForAMinute();
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
  });

  test("after a copy from a focused item, the timer closes the menu with focus back on the trigger", async () => {
    const { user, trigger, items } = renderMenu();
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    assertFocused(items()[0]);

    await copyWithFakeTimers(items()[0]);
    runTimersForAMinute();

    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assertFocused(trigger);
  });
});

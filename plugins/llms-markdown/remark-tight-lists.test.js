const test = require("node:test");
const assert = require("node:assert");
const remarkTightLists = require("./remark-tight-lists");

// Same path as the llms-txt plugin: HTML -> hast -> mdast -> Markdown.
function htmlToMarkdown(html) {
  const { fromHtml } = require("hast-util-from-html");
  const { toMdast } = require("hast-util-to-mdast");
  const { toMarkdown } = require("mdast-util-to-markdown");
  const mdast = toMdast(fromHtml(html, { fragment: true }));
  remarkTightLists()(mdast);
  return toMarkdown(mdast);
}

test("items with a nested list stay tight (hast-util-to-mdast marks them spread)", () => {
  const md = htmlToMarkdown(
    "<ul><li><code>a</code> (string)</li><li><code>b</code> (object)\n<ul><li><code>c</code></li><li><code>d</code></li></ul></li></ul>",
  );
  assert.strictEqual(md, "* `a` (string)\n* `b` (object)\n  * `c`\n  * `d`\n");
});

test("items with several paragraphs or a code block stay spread", () => {
  const md = htmlToMarkdown("<ul><li><p>One.</p><p>Two.</p></li><li><p>Three.</p></li></ul>");
  assert.strictEqual(md, "* One.\n\n  Two.\n\n* Three.\n");
  const code = htmlToMarkdown("<ol><li><p>Run:</p><pre><code>abs doctor\n</code></pre></li><li>Done.</li></ol>");
  assert.match(code, /Run:\n\n {3}```\n {3}abs doctor/);
});

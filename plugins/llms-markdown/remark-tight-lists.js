// Remark plugin: make compact lists tight in the generated Markdown.
// hast-util-to-mdast marks any <li> holding a nested list of two or more items
// as "spread", so every list with nested fields (all the API reference pages)
// came out with a blank line between bullets. A list item is compact when it
// has at most one non-list child (one paragraph plus nested lists); a list
// whose items are all compact is written tight. Items with several paragraphs
// or a code block keep their blank lines.
function isCompact(item) {
  return (item.children || []).filter((c) => c.type !== "list").length <= 1;
}

function walk(node) {
  for (const child of node.children || []) walk(child);
  if (node.type === "list" && node.children.every(isCompact)) {
    node.spread = false;
    for (const item of node.children) item.spread = false;
  }
}

module.exports = function remarkTightLists() {
  return walk;
};

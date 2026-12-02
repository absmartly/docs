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

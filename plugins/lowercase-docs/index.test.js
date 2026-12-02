const test = require("node:test");
const assert = require("node:assert");
const { lowercasePermalinks } = require("./index");

test("lowercasePermalinks lowercases permalinks and slugs at any depth, nothing else", () => {
  const docs = [
    {
      id: "APIs-and-SDKs/overview",
      source: "@site/docs/APIs-and-SDKs/overview.mdx",
      slug: "/APIs-and-SDKs/overview",
      permalink: "/docs/APIs-and-SDKs/overview/",
      sidebar: { link: { type: "generated-index", permalink: "/docs/Category/" } },
    },
  ];
  lowercasePermalinks(docs);
  assert.deepStrictEqual(docs[0], {
    id: "APIs-and-SDKs/overview",
    source: "@site/docs/APIs-and-SDKs/overview.mdx",
    slug: "/apis-and-sdks/overview",
    permalink: "/docs/apis-and-sdks/overview/",
    sidebar: { link: { type: "generated-index", permalink: "/docs/category/" } },
  });
});

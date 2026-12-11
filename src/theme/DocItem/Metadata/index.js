// Wraps the doc page <head> metadata to advertise the Markdown version of the
// page (generated at build time by @signalwire/docusaurus-plugin-llms-txt),
// so agents reading the HTML can discover it.
import React from "react";
import Head from "@docusaurus/Head";
import Metadata from "@theme-original/DocItem/Metadata";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import { markdownUrlFor } from "../../../utils/markdownUrl";

export default function MetadataWrapper(props) {
  const { metadata } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  const mdHref = markdownUrlFor(metadata.permalink, siteConfig.url);
  return (
    <>
      <Metadata {...props} />
      <Head>
        <link rel="alternate" type="text/markdown" href={mdHref} />
      </Head>
    </>
  );
}

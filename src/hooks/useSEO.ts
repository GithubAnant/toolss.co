import { useEffect } from "react";
import { DEFAULT_OG_IMAGE, SITE_URL } from "../lib/seo";

export interface SEOConfig {
  title: string;
  description: string;
  path?: string;
  robots?: string;
  ogImage?: string;
}

function setMeta(name: string, content: string, property = false) {
  const attr = property ? "property" : "name";
  let el = document.querySelector(`meta[${attr}="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function setCanonical(href: string) {
  let el = document.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
}

export function useSEO({
  title,
  description,
  path = "",
  robots = "index, follow",
  ogImage = DEFAULT_OG_IMAGE,
}: SEOConfig) {
  useEffect(() => {
    const url = `${SITE_URL}${path}`;

    document.title = title;
    setMeta("title", title);
    setMeta("description", description);
    setMeta("robots", robots);
    setMeta("og:title", title, true);
    setMeta("og:description", description, true);
    setMeta("og:url", url, true);
    setMeta("og:image", ogImage, true);
    setMeta("twitter:title", title);
    setMeta("twitter:description", description);
    setMeta("twitter:url", url);
    setMeta("twitter:image", ogImage);
    setCanonical(url);
  }, [title, description, path, robots, ogImage]);
}

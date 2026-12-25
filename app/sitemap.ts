import type { MetadataRoute } from "next"
import { pages, siteUrl } from "@/lib/site"

export default function sitemap(): MetadataRoute.Sitemap {
  return pages.map((page) => ({ url: `${siteUrl}${page}` }))
}

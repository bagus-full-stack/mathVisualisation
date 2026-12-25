// Public address of the site, needed for absolute preview-image and sitemap URLs.
// Read at build time: set SITE_URL (Vercel and Coolify provide a fallback).
const address =
  process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.COOLIFY_URL?.split(",")[0] || "http://localhost:3000"

export const siteUrl = new URL(address.includes("://") ? address : `https://${address}`).origin

export const siteName = "MathViz"
export const siteDescription = "Tracez, analysez et partagez des fonctions mathématiques en 2D, 3D et N dimensions."
export const logoColor = "#0d9488"

export const pages = ["", "/analyse", "/fonctions-avancees", "/dimensions", "/objet-3d", "/image", "/audio", "/partage", "/tutoriel"]

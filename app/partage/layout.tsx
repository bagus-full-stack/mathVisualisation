import type { Metadata } from "next"

export const metadata: Metadata = {
  title: { default: "Partage", template: "%s · MathViz" },
  description: "Créez un lien pour partager le graphique de votre fonction.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

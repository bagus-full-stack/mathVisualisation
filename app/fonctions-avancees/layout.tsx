import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Fonctions avancées",
  description: "Statistiques, comparaison de courbes, tangentes et tableau de valeurs.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

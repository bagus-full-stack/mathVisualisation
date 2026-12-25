import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Analyse de fonctions",
  description: "Dérivées, points critiques et intégrale d'une fonction, calculés en ligne.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

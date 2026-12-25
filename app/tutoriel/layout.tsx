import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Tutoriel",
  description: "Apprenez à tracer et analyser des fonctions avec MathViz.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

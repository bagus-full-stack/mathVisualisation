import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "N dimensions",
  description: "Explorez des fonctions à plusieurs variables par tranches, couleurs et animations.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

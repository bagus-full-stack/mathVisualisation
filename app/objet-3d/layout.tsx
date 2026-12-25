import type { Metadata } from "next"

export const metadata: Metadata = {
  title: "Objet 3D",
  description: "Affichez un fichier OBJ, STL, CSV ou JSON en 3D dans le navigateur.",
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}

import type { Metadata } from "next"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import AudioProcessor from "@/components/audio-processor"

export const metadata: Metadata = {
  title: "Traitement audio",
  description: "Effets, filtres et analyses audio (spectre, notes, voix) dans le navigateur.",
}

export default function AudioPage() {
  return (
    <div className="container mx-auto p-4 md:p-8">
      <h1 className="text-3xl font-bold mb-6 text-center">Traitement audio</h1>
      <Card>
        <CardHeader>
          <CardTitle>Importer un son et choisir un algorithme</CardTitle>
        </CardHeader>
        <CardContent>
          <AudioProcessor />
        </CardContent>
      </Card>
    </div>
  )
}

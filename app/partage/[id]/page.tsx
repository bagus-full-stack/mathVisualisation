import type { Metadata } from "next"
import { cache } from "react"
import { notFound } from "next/navigation"
import { db, ensureSchema } from "@/lib/db"
import SharedGraphView from "./shared-graph-view"

type Props = { params: Promise<{ id: string }> }

// cached so that the metadata and the page share one query
const findGraph = cache(async (id: string) => {
  await ensureSchema()
  const result = await db.execute({
    sql: "SELECT title, description, function_expression FROM shared_graphs WHERE id = ?",
    args: [id],
  })

  return result.rows[0]
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const row = await findGraph((await params).id)
  if (!row) return {}
  return {
    title: (row.title as string) || "Graphique partagé",
    description: (row.description as string) || `f(x) = ${row.function_expression}`,
    // visitor-written content stays out of search engines; link previews still work
    robots: { index: false },
  }
}

export default async function SharedGraphPage({ params }: Props) {
  const row = await findGraph((await params).id)
  if (!row) notFound()

  return (
    <SharedGraphView
      title={row.title as string}
      description={row.description as string}
      functionExpression={row.function_expression as string}
    />
  )
}

import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { db, ensureSchema } from "@/lib/db"
import { rateLimited, validateShare } from "@/lib/share"

export async function POST(request: NextRequest) {
  // the host sets this header; without a proxy every visitor shares one bucket
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown"
  if (rateLimited(ip)) return NextResponse.json({ error: "Trop de partages, réessayez dans une minute" }, { status: 429 })

  const body = await request.json().catch(() => null)
  const error = validateShare(body)
  if (error) return NextResponse.json({ error }, { status: 400 })
  const { title = "", description = "", functionExpression } = body

  await ensureSchema()

  // 12 hex chars: 8 gave a visible chance of collision after ~60k shares.
  const id = randomUUID().replace(/-/g, "").slice(0, 12)
  await db.execute({
    sql: "INSERT INTO shared_graphs (id, title, description, function_expression, created_at) VALUES (?, ?, ?, ?, ?)",
    args: [id, title, description, functionExpression, new Date().toISOString()],
  })

  return NextResponse.json({ id })
}

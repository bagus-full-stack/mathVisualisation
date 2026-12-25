import { createClient } from "@libsql/client"

// Falls back to a local SQLite file when no Turso credentials are set,
// so sharing works out of the box in dev. Set TURSO_DATABASE_URL /
// TURSO_AUTH_TOKEN in production to point at a real Turso database.
export const db = createClient({
  url: process.env.TURSO_DATABASE_URL || "file:local.db",
  authToken: process.env.TURSO_AUTH_TOKEN,
})

let schemaReady: Promise<unknown> | null = null

export function ensureSchema() {
  // checked here, not at import time, so that the build does not need the variable
  if (process.env.VERCEL && !process.env.TURSO_DATABASE_URL) {
    return Promise.reject(new Error("TURSO_DATABASE_URL manquant : un fichier local ne persiste pas sur Vercel"))
  }
  if (!schemaReady) {
    schemaReady = db.execute(`
      CREATE TABLE IF NOT EXISTS shared_graphs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        function_expression TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `).catch((e) => {
      schemaReady = null // don't cache a failure (e.g. volume not mounted yet)
      throw e
    })
  }
  return schemaReady
}

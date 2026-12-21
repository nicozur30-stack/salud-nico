import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";

const STORE_NAME = "salud-nico-db";
const BLOB_KEY = "bigboss-v1";

const NO_CACHE = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "Content-Type": "application/json; charset=utf-8",
};

export default async (req: Request, _context: Context) => {
  try {
    const store = getStore({ name: STORE_NAME, consistency: "strong" });

    if (req.method === "GET") {
      const db = await store.get(BLOB_KEY, { type: "json" });
      return new Response(
        JSON.stringify({ ok: true, db: db ?? null }),
        { status: 200, headers: NO_CACHE }
      );
    }

    if (req.method === "POST") {
      const body = await req.json().catch(() => null);
      if (!body || !body.db || typeof body.db !== "object" || !body.db.sessions) {
        return new Response(
          JSON.stringify({ ok: false, error: "Payload inválido: falta objeto db con sessions." }),
          { status: 400, headers: NO_CACHE }
        );
      }

      const incoming = body.db;
      const existing = (await store.get(BLOB_KEY, { type: "json" })) as Record<string, any> | null;

      // Guard against accidental overwrite by a much older client snapshot unless force=true
      if (
        existing &&
        !body.force &&
        typeof existing.updatedAt === "number" &&
        typeof incoming.updatedAt === "number" &&
        existing.updatedAt > incoming.updatedAt
      ) {
        return new Response(
          JSON.stringify({
            ok: true,
            stale: true,
            db: existing,
            updatedAt: existing.updatedAt,
          }),
          { status: 200, headers: NO_CACHE }
        );
      }

      const saved = { ...incoming, syncedAt: Date.now() };
      await store.setJSON(BLOB_KEY, saved);

      return new Response(
        JSON.stringify({ ok: true, stale: false, updatedAt: saved.updatedAt, syncedAt: saved.syncedAt }),
        { status: 200, headers: NO_CACHE }
      );
    }

    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
      status: 405,
      headers: NO_CACHE,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || String(err) }),
      { status: 500, headers: NO_CACHE }
    );
  }
};

export const config: Config = {
  path: "/api/sync",
  method: ["GET", "POST"],
};

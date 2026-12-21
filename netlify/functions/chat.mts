import { GoogleGenAI } from "@google/genai";
import { getStore } from "@netlify/blobs";
import type { Config, Context } from "@netlify/functions";
import saludData from "../../public/datos_salud.json" with { type: "json" };

const STORE_NAME = "salud-nico-db";
const BLOB_KEY = "bigboss-v1";

const JSON_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json; charset=utf-8",
};

function summarizeBigBoss(db: any, clientToday?: string) {
  if (!db || typeof db !== "object") return "Sin datos sincronizados de Big Boss todavía.";

  const hoy = clientToday || new Date().toISOString().slice(0, 10);
  const meals: any[] = Array.isArray(db.meals) ? db.meals : [];
  const comidasHoy = meals.filter((m) => m && m.d === hoy && m.st !== "plan");
  const planesHoy = meals.filter((m) => m && m.d === hoy && m.st === "plan");

  const sum = (arr: any[]) =>
    arr.reduce(
      (acc, m) => ({
        p: acc.p + (Number(m.g) || 0),
        c: acc.c + (Number(m.ch) || 0),
        k: acc.k + (Number(m.kc) || 0),
      }),
      { p: 0, c: 0, k: 0 }
    );

  const sHoy = sum(comidasHoy);
  const sPlan = sum(planesHoy);

  // Last 7 days meals summary
  const byDay: Record<string, { p: number; c: number; k: number; n: number }> = {};
  for (const m of meals) {
    if (!m || !m.d || m.st === "plan") continue;
    const r = (byDay[m.d] ||= { p: 0, c: 0, k: 0, n: 0 });
    r.p += Number(m.g) || 0;
    r.c += Number(m.ch) || 0;
    r.k += Number(m.kc) || 0;
    r.n += 1;
  }
  const ultimos7 = Object.keys(byDay)
    .sort()
    .slice(-7)
    .map((d) => `${d}: ${Math.round(byDay[d].k)} kcal, ${Math.round(byDay[d].p)}g P, ${Math.round(byDay[d].c)}g C (${byDay[d].n} comidas)`);

  // Recent workouts
  const sesiones = Object.values(db.sessions || {})
    .filter((s: any) => s && s.done && s.date)
    .sort((a: any, b: any) => (a.date < b.date ? 1 : -1))
    .slice(0, 5)
    .map((s: any) => {
      const exList = Object.values(s.ex || {})
        .filter((e: any) => e && e.sets && e.sets.length)
        .map((e: any) => `${e.x || "Ej"} (${e.sets[0]?.w ?? 0}kg: ${e.sets.map((x: any) => x.r).join("/")})`);
      return `${s.date} (${s.day}): ${exList.join("; ")}`;
    });

  // Recent weights & sleep
  const pesos = (Array.isArray(db.wt) ? db.wt : [])
    .slice(-5)
    .map((w: any) => `${w.d}: ${w.kg} kg${w.cm ? ` · cintura ${w.cm} cm` : ""}`);

  const sueno = (Array.isArray(db.sleep) ? db.sleep : [])
    .slice(-5)
    .map((z: any) => `${z.d}: ${z.h}h (${z.q})`);

  const bebidasHoy = (Array.isArray(db.bebidas) ? db.bebidas : []).filter((b: any) => b && b.d === hoy);
  const aguaMl = bebidasHoy.filter((b: any) => b.tipo === "agua").reduce((a: number, b: any) => a + (Number(b.ml) || 0), 0);
  const cafeMg = bebidasHoy.reduce((a: number, b: any) => a + (Number(b.mg) || 0), 0);

  return [
    `FECHA HOY: ${hoy}`,
    `METAS ACTUALES (Protocolo v3.2 Déficit Pro-T3 & Testosterona): 2.000 kcal (banda 1.900–2.100), 170 g proteína, 150 g carbos día de entreno / 130 g descanso, 70–80 g grasas limpias, 8.000–10.000 pasos/día.`,
    `HOY COMIDO (${comidasHoy.length} registros): ${Math.round(sHoy.k)} kcal · ${Math.round(sHoy.p)}g P · ${Math.round(sHoy.c)}g C.`,
    comidasHoy.length
      ? `DETALLE HOY: ${comidasHoy.map((m) => `${m.hm || ""} ${m.x} (${m.g ?? "?"}P/${m.ch ?? "?"}C/${m.kc ?? "?"}kcal)`).join(" | ")}`
      : "DETALLE HOY: aún sin comidas registradas hoy.",
    planesHoy.length ? `PLANEADO HOY: ${Math.round(sPlan.k)} kcal · ${Math.round(sPlan.p)}g P · ${Math.round(sPlan.c)}g C.` : "",
    `AGUA Y CAFEÍNA HOY: ${(aguaMl / 1000).toFixed(1)} L agua · ${cafeMg} mg cafeína.`,
    `ÚLTIMOS 7 DÍAS DE COMIDA:\n${ultimos7.join("\n") || "Sin registros"}`,
    `ÚLTIMAS 5 SESIONES DE GIMNASIO:\n${sesiones.join("\n") || "Sin registros"}`,
    `ÚLTIMAS PESADAS: ${pesos.join(" | ") || "Sin registros"}`,
    `ÚLTIMO SUEÑO: ${sueno.join(" | ") || "Sin registros"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export default async (req: Request, _context: Context) => {
  try {
    const body = await req.json().catch(() => null);
    const message = String(body?.message || "").trim();
    if (!message) {
      return new Response(JSON.stringify({ ok: false, error: "Falta el mensaje." }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    if (!Netlify.env.get("GEMINI_API_KEY") && !Netlify.env.get("GOOGLE_GEMINI_BASE_URL")) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: "Netlify AI Gateway todavía no está activo en este sitio. Hacé un deploy a producción en Netlify y reintentá.",
        }),
        { status: 503, headers: JSON_HEADERS }
      );
    }

    // Prefer client-passed db if fresher, otherwise read live Blobs store
    let liveDb = body?.db && body.db.sessions ? body.db : null;
    try {
      const store = getStore({ name: STORE_NAME, consistency: "strong" });
      const cloudDb = (await store.get(BLOB_KEY, { type: "json" })) as any;
      if (cloudDb && (!liveDb || (cloudDb.updatedAt || 0) > (liveDb.updatedAt || 0))) {
        liveDb = cloudDb;
      }
    } catch {
      // If Blobs unavailable locally, keep clientDb
    }

    const bbSummary = summarizeBigBoss(liveDb, body?.today);
    const systemInstruction = `Sos el asistente personal de salud, nutrición y entrenamiento de Nicolás Fernando Zurschmitten (39 años, 1,89 m, ~90,5 kg, toma levotiroxina).
Respondé siempre en español rioplatense claro, directo, práctico y basado ESTRICTAMENTE en sus datos reales.

REGLAS CLÍNICAS IMPORTANTES:
- Nunca le indiques cambiar su dosis de levotiroxina ni recetes medicamentos; cualquier ajuste farmacológico debe decidirlo con un endocrinólogo.
- Recordá que empezó Vitamina D (10.000 UI/día) alrededor del 20/09/2026 (3 días antes del lab del 23/09 que dio 34.9), por lo que debe re-testear 25-OH Vit D pronto.
- Ya corrigió el Selenio (7.6 → 12.7 ug/dL), así que no necesita suplementar selenio alto.
- Su foco actual es: (1) bajar grasa abdominal ("salvavidas") con déficit real de 2.000 kcal (170g P, 150g C entreno / 130g descanso, 70–80g grasas limpias + 8.000–10.000 pasos/día) SIN volver a keto estricta, (2) mitigar tiroiditis de Hashimoto / reactivar conversión T4→T3, (3) mejorar testosterona (3.57 / Libre 68.2), y (4) preparar una segunda opinión endocrinológica.
- Sé conciso, concreto y útil. Si te pregunta qué comer o cuánto le falta hoy, hacé las cuentas exactas con sus comidas de hoy.

=== DATOS EN VIVO DE BIG BOSS ===
${bbSummary}

=== HISTORIAL CLÍNICO Y ECOGRAFÍAS (2018–2026) ===
${JSON.stringify(saludData)}`;

    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    const contents = [
      ...history.map((h: any) => ({
        role: h.role === "assistant" ? "model" : "user",
        parts: [{ text: String(h.content || "") }],
      })),
      { role: "user", parts: [{ text: message }] },
    ];

    const ai = new GoogleGenAI({});
    const preferredModel = Netlify.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
    const modelsToTry = [preferredModel, "gemini-3.5-flash", "gemini-3-flash-preview"];

    let replyText = "";
    let usedModel = preferredModel;
    let lastError: any = null;

    for (const model of modelsToTry) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            temperature: 0.4,
            maxOutputTokens: 900,
          },
        });
        replyText = (res.text || "").trim();
        usedModel = model;
        if (replyText) break;
      } catch (e) {
        lastError = e;
      }
    }

    if (!replyText) {
      throw lastError || new Error("El modelo no devolvió respuesta.");
    }

    return new Response(
      JSON.stringify({ ok: true, reply: replyText, model: usedModel }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || String(err) }),
      { status: 500, headers: JSON_HEADERS }
    );
  }
};

export const config: Config = {
  path: "/api/chat",
  method: ["POST"],
  rateLimit: {
    action: "rate_limit",
    aggregateBy: "ip",
    windowSize: 600,
    windowLimit: 40,
  },
};

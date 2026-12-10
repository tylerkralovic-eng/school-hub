/**
 * Cost test: re-read one family's recent school emails with several Claude
 * models and compare what each found and what it cost.
 *
 *   ANTHROPIC_API_KEY=… npx tsx --conditions=react-server scripts/cost-test.ts <family-id> [days=30] [out-dir]
 *
 * Reads emails through the Supabase Management API (curl, so the session
 * proxy adds the access token). Writes nothing to the database. Text only:
 * email images aren't re-downloaded, so image-heavy emails cost somewhat
 * more in production than here (the report counts them).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { extract } from "@/lib/pipeline/extract";
import type { ExtractedItem } from "@/lib/pipeline/schema";
import { topicSimilarity } from "@/lib/pipeline/smart";
import { fmt } from "@/lib/time";

const PROJECT = process.env.SUPABASE_PROJECT_REF ?? "dlsgujwplhsymyhbclzz";
const MODELS = (process.env.COST_TEST_MODELS ?? "claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5").split(",");
// $ per million tokens: input, output. Cache writes 1.25×, reads 0.1× of input.
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const [familyId, daysArg, outArg] = process.argv.slice(2);
if (!familyId || !/^[0-9a-f-]{36}$/.test(familyId)) throw new Error("usage: cost-test.ts <family-id> [days] [out-dir]");
const days = Number(daysArg ?? 30);
const outDir = outArg ?? "cost-test-out";

function sql<T>(query: string): T[] {
  const out = execFileSync("curl", ["-s", "-X", "POST", `https://api.supabase.com/v1/projects/${PROJECT}/database/query`, "-H", "Authorization: Bearer proxy-injected", "-H", "Content-Type: application/json", "--data-binary", JSON.stringify({ query })], { maxBuffer: 64 * 1024 * 1024 }).toString();
  const parsed = JSON.parse(out);
  if (!Array.isArray(parsed)) throw new Error(`query failed: ${out.slice(0, 300)}`);
  return parsed as T[];
}

type Doc = { id: string; title: string | null; sender: string | null; text_content: string; received_at: string; images: number; platform_key: string | null };
const fam = sql<{ timezone: string }>(`select timezone from families where id = '${familyId}'`)[0];
if (!fam) throw new Error("family not found");
const tz = fam.timezone;
const docs = sql<Doc>(`select id, title, sender, text_content, received_at, coalesce(array_length(image_paths,1),0) images, platform_key from source_documents where family_id='${familyId}' and channel='gmail' and text_content is not null and received_at > now() - interval '${days} days' order by received_at`);
const children = sql<{ id: string; first_name: string; grade: string | null; school_id: string | null; aliases: string[] }>(`select id, first_name, grade, school_id, aliases from children where family_id='${familyId}'`);
const schools = sql<{ id: string; name: string }>(`select id, name from schools where family_id='${familyId}'`);

type Run = { docId: string; items: ExtractedItem[]; usage: { input: number; output: number; cacheWrite: number; cacheRead: number }; ms: number; error?: string };
const results: Record<string, Run[]> = {};

async function runModel(model: string) {
  const runs: Run[] = [];
  const queue = [...docs];
  const worker = async () => {
    while (queue.length) {
      const d = queue.shift()!;
      const usage = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 };
      const t0 = Date.now();
      try {
        const ex = await extract({
          text: d.text_content,
          files: [],
          channel: "gmail",
          sender: d.sender,
          subject: d.title,
          receivedAt: d.received_at,
          receivedLocal: fmt(d.received_at, tz, { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }),
          timezone: tz,
          roster: { children, schools },
          model,
          ...(d.platform_key === "appointment_scan" ? { focus: "appointments" as const } : {}),
          onUsage: (u) => Object.assign(usage, u),
        });
        runs.push({ docId: d.id, items: ex.items, usage, ms: Date.now() - t0 });
      } catch (e) {
        runs.push({ docId: d.id, items: [], usage, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
      }
      process.stdout.write(".");
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(` ${model} done`);
  return runs;
}

const cost = (model: string, u: Run["usage"]) => {
  const [i, o] = PRICES[model] ?? [NaN, NaN];
  return (u.input * i + u.cacheWrite * i * 1.25 + u.cacheRead * i * 0.1 + u.output * o) / 1e6;
};
const key = (it: ExtractedItem) => it.date ?? "";
/** Share of the reference model's items that the other model also found (same date, similar title). */
function recall(ref: Run[], other: Run[]) {
  let total = 0;
  let found = 0;
  const missed: { email: string; item: string }[] = [];
  for (const r of ref) {
    const o = other.find((x) => x.docId === r.docId);
    for (const it of r.items.filter((x) => !x.other_group)) {
      total++;
      if (o?.items.some((x) => key(x) === key(it) && topicSimilarity(x.title, it.title) >= 0.4)) found++;
      else missed.push({ email: docs.find((d) => d.id === r.docId)?.title ?? "", item: `${it.date ?? "no date"} · ${it.title}` });
    }
  }
  return { total, found, pct: total ? found / total : 1, missed };
}

(async () => {
  const chars = docs.reduce((n, d) => n + d.text_content.length, 0);
  if (process.env.COST_TEST_DRY) {
    console.log(`dry run: ${docs.length} emails, ${children.length} children, ${schools.length} schools, ~${Math.round(chars / 4)} text tokens`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  console.log(`${docs.length} emails from the last ${days} days (${docs.filter((d) => d.images).length} had images, not re-sent here)`);
  for (const m of MODELS) results[m] = await runModel(m);
  const ref = MODELS[0];
  const summary = MODELS.map((m) => {
    const runs = results[m];
    const total = runs.reduce((n, r) => n + cost(m, r.usage), 0);
    const tokens = runs.reduce((a, r) => ({ input: a.input + r.usage.input + r.usage.cacheWrite + r.usage.cacheRead, output: a.output + r.usage.output }), { input: 0, output: 0 });
    return {
      model: m,
      emails: runs.length,
      errors: runs.filter((r) => r.error).length,
      items: runs.reduce((n, r) => n + r.items.filter((x) => !x.other_group).length, 0),
      costTotal: total,
      costPerEmail: total / Math.max(1, runs.length),
      costPer30Days: (total / days) * 30,
      tokens,
      avgSeconds: runs.reduce((n, r) => n + r.ms, 0) / Math.max(1, runs.length) / 1000,
      vsReference: m === ref ? null : recall(results[ref], runs),
    };
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/summary.json`, JSON.stringify({ days, emails: docs.length, withImages: docs.filter((d) => d.images).length, summary }, null, 2));
  writeFileSync(`${outDir}/runs.json`, JSON.stringify(results, null, 1));
  for (const s of summary)
    console.log(`${s.model.padEnd(18)} $${s.costTotal.toFixed(3)} total · $${s.costPerEmail.toFixed(4)}/email · $${s.costPer30Days.toFixed(2)}/30 days · ${s.items} items · ${s.errors} errors · ${s.avgSeconds.toFixed(1)}s avg${s.vsReference ? ` · found ${Math.round(s.vsReference.pct * 100)}% of ${ref}'s items` : ""}`);
})();

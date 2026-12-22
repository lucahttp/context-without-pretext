import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseDocument } from "yaml";
import { z } from "zod";
import { DEFAULT_DB, DEFAULT_MANIFEST, openContextRouter } from "../compose.js";
import type { ContextRouter } from "../core/router.js";
import { errorMessage, type Profile } from "../core/types.js";

const questionSchema = z
  .object({
    id: z.string().min(1),
    query: z.string().min(1),
    lang: z.enum(["en", "es"]).default("en"),
    gold_paths: z.array(z.string().min(1)).optional(),
    gold_titles: z.array(z.string().min(1)).optional(),
    scope: z.enum(["auto", "memory", "web", "code", "public_code"]).optional(),
  })
  .refine((q) => (q.gold_paths?.length ?? 0) + (q.gold_titles?.length ?? 0) > 0, {
    message: "each question needs gold_paths or gold_titles",
  });

const questionsFileSchema = z.object({
  questions: z.array(questionSchema).min(1),
});

export type EvalQuestion = z.infer<typeof questionSchema>;

export interface EvalQuestionResult {
  id: string;
  query: string;
  lang: "en" | "es";
  rank: number | null;
  reciprocalRank: number;
  tokensUsed: number;
  topPath: string | null;
}

export interface EvalLangSummary {
  total: number;
  hitsAtK: number;
  hitRateAtK: number;
  mrr: number;
}

export interface EvalSummary {
  profile: Profile;
  k: number;
  total: number;
  hitsAtK: number;
  hitRateAtK: number;
  mrr: number;
  avgTokensUsed: number;
  byLang: Record<"en" | "es", EvalLangSummary>;
  questions: EvalQuestionResult[];
}

function summarize(questions: EvalQuestionResult[], k: number): EvalLangSummary {
  const total = questions.length;
  const hitsAtK = questions.filter((q) => q.rank !== null && q.rank <= k).length;
  const mrr = total ? questions.reduce((sum, q) => sum + q.reciprocalRank, 0) / total : 0;
  return { total, hitsAtK, hitRateAtK: total ? hitsAtK / total : 0, mrr };
}

export async function loadQuestions(questionsPath: string): Promise<EvalQuestion[]> {
  const raw = await readFile(resolve(questionsPath), "utf8");
  const doc = parseDocument(raw);
  if (doc.errors.length > 0) throw new Error(`YAML error in ${questionsPath}: ${doc.errors[0]?.message}`);
  const parsed = questionsFileSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    throw new Error(
      `Invalid questions file: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  }
  return parsed.data.questions;
}

/** Run the question set against an already-open router (used by `eval` and by the model bake-off). */
export async function evaluateRouter(router: ContextRouter, questions: EvalQuestion[], k = 5): Promise<EvalSummary> {
  const results: EvalQuestionResult[] = [];
  for (const question of questions) {
    const response = await router.search({
      query: question.query,
      ...(question.scope ? { scope: question.scope } : {}),
      limit: Math.max(k, 10),
      budgetTokens: 20_000,
    });
    const goldPaths = new Set(question.gold_paths ?? []);
    const goldTitles = new Set(question.gold_titles ?? []);
    let rank: number | null = null;
    response.hits.forEach((hit, index) => {
      if (rank !== null) return;
      if (goldPaths.has(hit.path) || goldTitles.has(hit.title)) rank = index + 1;
    });
    results.push({
      id: question.id,
      query: question.query,
      lang: question.lang,
      rank,
      reciprocalRank: rank ? 1 / rank : 0,
      tokensUsed: response.tokensUsed,
      topPath: response.hits[0]?.path ?? null,
    });
  }
  const all = summarize(results, k);
  const byLang = {
    en: summarize(results.filter((q) => q.lang === "en"), k),
    es: summarize(results.filter((q) => q.lang === "es"), k),
  };
  const tokens = results.reduce((sum, q) => sum + q.tokensUsed, 0);
  return {
    profile: router.profile,
    k,
    total: all.total,
    hitsAtK: all.hitsAtK,
    hitRateAtK: all.hitRateAtK,
    mrr: all.mrr,
    avgTokensUsed: all.total ? Math.round(tokens / all.total) : 0,
    byLang,
    questions: results,
  };
}

export async function runEval(options: {
  questionsPath: string;
  manifestPath?: string;
  dbPath?: string;
  profile?: Profile;
  k?: number;
}): Promise<EvalSummary> {
  const k = options.k ?? 5;
  const questions = await loadQuestions(options.questionsPath);
  const router = await openContextRouter({
    manifestPath: options.manifestPath ?? DEFAULT_MANIFEST,
    dbPath: options.dbPath ?? DEFAULT_DB,
    profile: options.profile ?? "private",
  });
  try {
    return await evaluateRouter(router, questions, k);
  } finally {
    await router.close();
  }
}

export async function runEvalFromCli(options: {
  questionsPath?: string;
  manifestPath?: string;
  dbPath?: string;
  profile?: Profile;
  json?: boolean;
  k?: number;
  minHitRate?: number;
}): Promise<number> {
  try {
    const summary = await runEval({
      questionsPath: options.questionsPath ?? "eval/questions.yaml",
      ...(options.manifestPath ? { manifestPath: options.manifestPath } : {}),
      ...(options.dbPath ? { dbPath: options.dbPath } : {}),
      ...(options.profile ? { profile: options.profile } : {}),
      ...(options.k ? { k: options.k } : {}),
    });
    if (options.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      for (const q of summary.questions) {
        const hit = q.rank !== null && q.rank <= summary.k;
        console.log(`${hit ? "HIT " : "MISS"} [${q.lang}] rank=${q.rank ?? "-"} tokens=${q.tokensUsed} ${q.id}: ${q.query}`);
      }
      console.log(
        `hit@${summary.k}=${summary.hitsAtK}/${summary.total} (${(summary.hitRateAtK * 100).toFixed(1)}%) ` +
          `MRR=${summary.mrr.toFixed(3)} avgTokens=${summary.avgTokensUsed} | ` +
          `en: hit@${summary.k}=${summary.byLang.en.hitsAtK}/${summary.byLang.en.total} MRR=${summary.byLang.en.mrr.toFixed(3)} | ` +
          `es: hit@${summary.k}=${summary.byLang.es.hitsAtK}/${summary.byLang.es.total} MRR=${summary.byLang.es.mrr.toFixed(3)}`,
      );
    }
    if (options.minHitRate !== undefined && summary.hitRateAtK < options.minHitRate) {
      console.error(`eval failed: hit@${summary.k} ${summary.hitRateAtK.toFixed(3)} < ${options.minHitRate}`);
      return 1;
    }
    return 0;
  } catch (err) {
    console.error(`eval error: ${errorMessage(err)}`);
    return 1;
  }
}

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import { openContextRouter } from "../compose.js";
import { embeddingSchema } from "../core/manifest.js";
import { errorMessage } from "../core/types.js";
import { evaluateRouter, loadQuestions, type EvalSummary } from "./run-eval.js";

const candidateSchema = z.object({
  id: z.string().min(1),
  note: z.string().optional(),
  embedding: embeddingSchema,
});
const bakeoffSchema = z.object({ candidates: z.array(candidateSchema).min(1) });
type Candidate = z.infer<typeof candidateSchema>;

export interface BakeoffLangRow {
  hitsAtK: number;
  total: number;
  hitRateAtK: number;
  mrr: number;
}

export interface BakeoffRow {
  id: string;
  note?: string;
  model: string;
  dtype?: string;
  dims: number;
  pooling?: string;
  hitRateAtK?: number;
  mrr?: number;
  en?: BakeoffLangRow;
  es?: BakeoffLangRow;
  avgTokensUsed?: number;
  seconds?: number;
  error?: string;
}

export interface BakeoffResult {
  generatedAt: string;
  k: number;
  questions: number;
  rows: BakeoffRow[];
}

async function loadCandidates(path: string): Promise<Candidate[]> {
  const raw = await readFile(resolve(path), "utf8");
  const doc = parseDocument(raw);
  if (doc.errors.length > 0) throw new Error(`YAML error in ${path}: ${doc.errors[0]?.message}`);
  const parsed = bakeoffSchema.safeParse(doc.toJS());
  if (!parsed.success) {
    throw new Error(
      `Invalid bakeoff config: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
    );
  }
  return parsed.data.candidates;
}

function langRow(summary: EvalSummary, lang: "en" | "es"): BakeoffLangRow {
  const row = summary.byLang[lang];
  return {
    hitsAtK: row.hitsAtK,
    total: row.total,
    hitRateAtK: Number(row.hitRateAtK.toFixed(4)),
    mrr: Number(row.mrr.toFixed(4)),
  };
}

/** Run every candidate against the same corpus, chunker, fusion settings and eval questions. */
export async function runBakeoff(
  options: {
    configPath?: string;
    questionsPath?: string;
    k?: number;
    only?: string[];
    rootDir?: string;
    benchDir?: string;
    log?: (line: string) => void;
  } = {},
): Promise<BakeoffResult> {
  const rootDir = resolve(options.rootDir ?? process.cwd());
  const configPath = resolve(options.configPath ?? "eval/bakeoff.yaml");
  const questionsPath = resolve(options.questionsPath ?? "eval/bakeoff.questions.yaml");
  const benchRoot = resolve(options.benchDir ?? join(rootDir, ".context", "bench"));
  const log = options.log ?? ((line: string) => console.error(line));
  const k = options.k ?? 5;
  const only = options.only ?? [];
  const candidates = (await loadCandidates(configPath)).filter((c) => only.length === 0 || only.includes(c.id));
  if (candidates.length === 0) throw new Error(`No bakeoff candidates matched: ${only.join(", ")}`);
  const questions = await loadQuestions(questionsPath);
  const rows: BakeoffRow[] = [];

  for (const candidate of candidates) {
    const started = Date.now();
    const label = `[bakeoff] ${candidate.id} (${candidate.embedding.model})`;
    log(`${label}: indexing ${questions.length} questions...`);
    const dir = join(benchRoot, candidate.id);
    try {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
      const manifestPath = join(dir, "context.index.yaml");
      const manifest = {
        version: 1,
        project: `bakeoff-${candidate.id}`,
        embedding: candidate.embedding,
        chunker: { maxTokens: 384, overlapTokens: 48 },
        index: { rrfK: 60, lexicalWeight: 0.4, vectorWeight: 0.6, minVectorSimilarity: 0.2 },
        sources: [
          {
            id: "memory",
            kind: "memory",
            visibility: "private",
            paths: ["docs/**/*.md", "context/notes/**/*.md"],
          },
        ],
      };
      await writeFile(manifestPath, stringify(manifest), "utf8");
      const router = await openContextRouter({
        manifestPath,
        dbPath: join(dir, "router.db"),
        profile: "private",
        webFetcher: null,
        rootDir,
      });
      try {
        await router.sync();
        const summary = await evaluateRouter(router, questions, k);
        const seconds = Number(((Date.now() - started) / 1000).toFixed(1));
        rows.push({
          id: candidate.id,
          ...(candidate.note ? { note: candidate.note } : {}),
          model: candidate.embedding.model,
          ...(candidate.embedding.dtype ? { dtype: candidate.embedding.dtype } : {}),
          dims: candidate.embedding.dims,
          ...(candidate.embedding.pooling ? { pooling: candidate.embedding.pooling } : {}),
          hitRateAtK: Number(summary.hitRateAtK.toFixed(4)),
          mrr: Number(summary.mrr.toFixed(4)),
          en: langRow(summary, "en"),
          es: langRow(summary, "es"),
          avgTokensUsed: summary.avgTokensUsed,
          seconds,
        });
        log(
          `${label}: hit@${k}=${(summary.hitRateAtK * 100).toFixed(1)}% MRR=${summary.mrr.toFixed(3)} | ` +
            `en ${summary.byLang.en.hitsAtK}/${summary.byLang.en.total} es ${summary.byLang.es.hitsAtK}/${summary.byLang.es.total} (${seconds}s)`,
        );
      } finally {
        await router.close();
      }
    } catch (err) {
      const message = errorMessage(err);
      rows.push({
        id: candidate.id,
        ...(candidate.note ? { note: candidate.note } : {}),
        model: candidate.embedding.model,
        dims: candidate.embedding.dims,
        error: message,
      });
      log(`${label}: FAILED ${message}`);
    }
  }

  return { generatedAt: new Date().toISOString(), k, questions: questions.length, rows };
}

function renderTable(result: BakeoffResult): string {
  const lines = [
    `| Candidate | Model | Dims | hit@${result.k} | MRR | EN hit@${result.k} | ES hit@${result.k} | avg tokens | s |`,
    "| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const row of result.rows) {
    if (row.error) {
      lines.push(`| ${row.id} | ${row.model} | ${row.dims} | ERROR: ${row.error.replace(/\|/g, "/").slice(0, 80)} | | | | | |`);
      continue;
    }
    lines.push(
      `| ${row.id} | ${row.model} | ${row.dims} | ${((row.hitRateAtK ?? 0) * 100).toFixed(1)}% | ${(row.mrr ?? 0).toFixed(3)} | ` +
        `${row.en?.hitsAtK}/${row.en?.total} (${((row.en?.hitRateAtK ?? 0) * 100).toFixed(0)}%) | ` +
        `${row.es?.hitsAtK}/${row.es?.total} (${((row.es?.hitRateAtK ?? 0) * 100).toFixed(0)}%) | ${row.avgTokensUsed ?? "-"} | ${row.seconds ?? "-"} |`,
    );
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      config: { type: "string" },
      questions: { type: "string" },
      k: { type: "string" },
      only: { type: "string", multiple: true },
      out: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });
  const only = (values.only ?? []).flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean);
  const result = await runBakeoff({
    ...(values.config ? { configPath: values.config } : {}),
    ...(values.questions ? { questionsPath: values.questions } : {}),
    ...(values.k ? { k: Number(values.k) } : {}),
    ...(only.length ? { only } : {}),
  });
  if (values.out) await writeFile(resolve(values.out), `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(values.json ? JSON.stringify(result, null, 2) : renderTable(result));
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly) {
  main().catch((err) => {
    console.error(`bakeoff error: ${errorMessage(err)}`);
    process.exitCode = 1;
  });
}

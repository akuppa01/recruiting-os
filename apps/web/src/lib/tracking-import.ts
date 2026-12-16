// Bulk tracking import: match each item to an existing job by id or by company + title, else (optionally) create the job,
// then apply the tracking patch. Used by POST /api/tracking/import so other tools (and Claude) can keep the tracker current.
import { createHash } from "node:crypto";
import { NormalizedJob, type Ctx } from "@ros/core";
import { SupabaseStore } from "@ros/db";
import { readTracking, setTracking, type Tracking, type TrackingPatch } from "./tracking";

export interface ImportItem {
  jobId?: string;
  company: string;
  title: string;
  link?: string;
  location?: string;
  create?: boolean;          // create the job when no match is found (default true)
  tracking: TrackingPatch;
}
export interface ImportResult { company: string; title: string; result: "updated" | "created" | "not_found" | "ambiguous" | "error"; jobId?: string; matchedTitle?: string; detail?: string }

const SUFFIX = /\b(inc|incorporated|corp|corporation|co|company|llc|ltd|plc|industries|brands|group|holdings|technologies|technology)\b/g;
export const normCompany = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["the", "and", "of", "for", "a", "an", "in", "to", "intern", "internship", "summer", "mba", "2027", "2026", "-", "&"]);
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w)));

export function titleSimilarity(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const w of x) if (y.has(w)) inter++;
  return inter / Math.min(x.size, y.size); // overlap coefficient: a short title fully inside a long one scores 1
}

export function companyMatches(a: string, b: string): boolean {
  const x = normCompany(a), y = normCompany(b);
  if (!x || !y) return false;
  return x === y || x.startsWith(y + " ") || y.startsWith(x + " ") || x.replace(/ /g, "") === y.replace(/ /g, "");
}

/** Best job for a company + title. Returns null if none clears the bar, "ambiguous" if two tie. Pure. */
export function matchJob<J extends { id: string; company: string; title: string }>(jobs: J[], company: string, title: string): J | "ambiguous" | null {
  const scored = jobs.filter((j) => companyMatches(j.company, company)).map((j) => ({ j, s: titleSimilarity(j.title, title) })).filter((r) => r.s >= 0.6).sort((p, q) => q.s - p.s);
  if (!scored.length) return null;
  if (scored.length > 1 && scored[0]!.s === scored[1]!.s && scored[0]!.j.title !== scored[1]!.j.title) return "ambiguous";
  return scored[0]!.j;
}

const isUrl = (s?: string) => { try { return !!s && /^https?:$/.test(new URL(s).protocol); } catch { return false; } };

export async function importTracking(store: SupabaseStore, ctx: Ctx, items: ImportItem[], dryRun = false): Promise<ImportResult[]> {
  const rows = await store.searchJobs(ctx, { limit: 2000 });
  const jobs = rows.filter((r) => r.stage !== "duplicate").map((r) => ({ id: r.id, company: r.normalized.company, title: r.normalized.title }));
  const out: ImportResult[] = [];
  for (const it of items) {
    const base = { company: it.company, title: it.title };
    try {
      let jobId = it.jobId && jobs.some((j) => j.id === it.jobId) ? it.jobId : undefined;
      let matchedTitle: string | undefined;
      if (!jobId) {
        const m = matchJob(jobs, it.company, it.title);
        if (m === "ambiguous") { out.push({ ...base, result: "ambiguous", detail: "More than one job fits; pass jobId." }); continue; }
        if (m) { jobId = m.id; matchedTitle = m.title; }
      }
      if (!jobId) {
        if (it.create === false) { out.push({ ...base, result: "not_found" }); continue; }
        if (dryRun) { out.push({ ...base, result: "created", detail: "dry run: would create" }); continue; }
        jobId = await createTrackedJob(store, ctx, it);
        jobs.push({ id: jobId, company: it.company, title: it.title });
        await setTracking(store, ctx, jobId, it.tracking);
        out.push({ ...base, result: "created", jobId });
        continue;
      }
      if (!dryRun) await setTracking(store, ctx, jobId, it.tracking);
      out.push({ ...base, result: "updated", jobId, matchedTitle });
    } catch (e) {
      out.push({ ...base, result: "error", detail: e instanceof Error ? e.message.slice(0, 300) : "failed" });
    }
  }
  return out;
}

async function createTrackedJob(store: SupabaseStore, ctx: Ctx, it: ImportItem): Promise<string> {
  const key = `tracker|${normCompany(it.company)}|${it.title.toLowerCase().trim()}`;
  const link = isUrl(it.link) ? it.link! : undefined;
  const ing = await store.createIngestion(ctx, {
    source: "manual_text", job: { title: it.title, company: it.company, location: it.location, applyUrl: link, sourceUrl: link },
    idempotencyKey: key.slice(0, 200), note: "Added from the application tracker",
  });
  const normalized = NormalizedJob.parse({
    title: it.title, company: it.company, location: it.location ?? null, applyUrl: link ?? null, sourceUrl: link ?? null,
    isInternship: true, dedupeKey: createHash("sha256").update(key).digest("hex"),
  });
  const { job } = await store.upsertJob(ctx, ing.id, normalized);
  await store.updateIngestion(ctx, ing.id, { status: "done", jobId: job.id }); // never re-processed by the ingest sweep
  return job.id;
}

export type { Tracking };
export { readTracking };

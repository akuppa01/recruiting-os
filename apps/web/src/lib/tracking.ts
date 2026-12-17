// Manual application tracking. Stored inside jobs.normalized.tracking (no schema change needed), scoped by tenant+user on every write.
// Tracks per job: status, dates, the resume version used, whether the company confirmed the application, notes,
// and the people contacted at the company (channel, date sent, status, follow-up date, notes).
import type { Ctx, JobStage, Store } from "@ros/core";
import { SupabaseStore } from "@ros/db";

export const TRACK_STATUSES = ["saved", "queued", "applied", "ready_to_contact", "interviewing", "rejected", "offer"] as const;
export type TrackStatus = (typeof TRACK_STATUSES)[number];

export const OUTREACH_CHANNELS = ["linkedin", "linkedin_inmail", "email", "referral", "other"] as const;
export type OutreachChannel = (typeof OUTREACH_CHANNELS)[number];
export const OUTREACH_STATUSES = ["drafted", "pending", "accepted", "replied", "no_reply", "declined", "meeting"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export interface OutreachEntry {
  id: string;
  name: string;
  title: string;
  channel: OutreachChannel;
  sentAt: string | null;      // YYYY-MM-DD
  status: OutreachStatus;
  followUpAt: string | null;  // YYYY-MM-DD
  notes: string;
  updatedAt: string | null;
}

export interface Tracking {
  status: TrackStatus | null;
  notes: string;
  followUpAt: string | null;
  appliedAt: string | null;
  resumeVersion: string;      // e.g. "targets/anduril (v4)"
  resumeUrl: string;          // link to the exact file that was submitted (e.g. Google Drive)
  confirmed: boolean;         // the company confirmed receipt (email or portal)
  confirmationNote: string;   // where the confirmation is, e.g. "confirmation email Dec 16"
  outreach: OutreachEntry[];
}
export const EMPTY_TRACKING: Tracking = {
  status: null, notes: "", followUpAt: null, appliedAt: null, resumeVersion: "", resumeUrl: "", confirmed: false, confirmationNote: "", outreach: [],
};

const STAGE_FOR: Partial<Record<TrackStatus, JobStage>> = { queued: "applying", applied: "applied", ready_to_contact: "applied", interviewing: "interviewing", offer: "offer", rejected: "rejected" };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");
export const safeUrl = (v: unknown): string => { try { return typeof v === "string" && /^https:$/.test(new URL(v).protocol) ? v.slice(0, 1000) : ""; } catch { return ""; } };
const date = (v: unknown) => (typeof v === "string" && DATE_RE.test(v) ? v : null);

/* eslint-disable @typescript-eslint/no-explicit-any */
function readOutreach(v: unknown): OutreachEntry[] {
  if (!Array.isArray(v)) return [];
  return v.filter((o) => o && typeof o === "object" && typeof (o as any).name === "string").map((o: any, i) => ({
    id: typeof o.id === "string" && o.id ? o.id : `c${i + 1}`,
    name: str(o.name, 200),
    title: str(o.title, 300),
    channel: (OUTREACH_CHANNELS as readonly string[]).includes(o.channel) ? o.channel : "other",
    sentAt: date(o.sentAt),
    status: (OUTREACH_STATUSES as readonly string[]).includes(o.status) ? o.status : "pending",
    followUpAt: date(o.followUpAt),
    notes: str(o.notes, 2000),
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : null,
  }));
}

export function readTracking(normalized: unknown): Tracking {
  const t = (normalized as any)?.tracking;
  if (!t || typeof t !== "object") return { ...EMPTY_TRACKING, outreach: [] };
  return {
    status: TRACK_STATUSES.includes(t.status) ? t.status : null,
    notes: typeof t.notes === "string" ? t.notes : "",
    followUpAt: typeof t.followUpAt === "string" ? t.followUpAt : null,
    appliedAt: typeof t.appliedAt === "string" ? t.appliedAt : null,
    resumeVersion: str(t.resumeVersion, 300),
    resumeUrl: safeUrl(t.resumeUrl),
    confirmed: t.confirmed === true,
    confirmationNote: str(t.confirmationNote, 500),
    outreach: readOutreach(t.outreach),
  };
}

export interface OutreachInput {
  id?: string; name: string; title?: string; channel?: OutreachChannel; sentAt?: string | null;
  status?: OutreachStatus; followUpAt?: string | null; notes?: string;
}
export interface TrackingPatch {
  status?: TrackStatus | null; notes?: string; followUpAt?: string | null;
  appliedOn?: string | null;            // YYYY-MM-DD the application went in (defaults to today when status becomes applied)
  resumeVersion?: string; resumeUrl?: string; confirmed?: boolean; confirmationNote?: string;
  outreach?: OutreachInput[];           // upserted by id, else by name (case-insensitive) + channel; existing entries are never dropped
  removeOutreachIds?: string[];         // explicit removal only
}

const outreachKey = (o: { name: string; channel?: string }) => `${o.name.trim().toLowerCase()}|${o.channel ?? "other"}`;

/** Merge outreach updates into the current list. Never drops an entry unless its id is listed in `remove`. Pure. */
export function mergeOutreach(cur: OutreachEntry[], updates: OutreachInput[] = [], remove: string[] = [], now = new Date().toISOString()): OutreachEntry[] {
  const out = cur.filter((o) => !remove.includes(o.id)).map((o) => ({ ...o }));
  let n = cur.reduce((m, o) => Math.max(m, Number(o.id.replace(/^c/, "")) || 0), 0);
  for (const u of updates) {
    if (!u.name?.trim()) continue;
    const idx = u.id ? out.findIndex((o) => o.id === u.id) : out.findIndex((o) => outreachKey(o) === outreachKey({ name: u.name, channel: u.channel ?? "other" }));
    const base: OutreachEntry = idx >= 0 ? out[idx]! : { id: `c${++n}`, name: u.name.trim(), title: "", channel: "other", sentAt: null, status: "pending", followUpAt: null, notes: "", updatedAt: null };
    const next: OutreachEntry = {
      ...base,
      name: u.name.trim().slice(0, 200),
      title: u.title !== undefined ? u.title.slice(0, 300) : base.title,
      channel: u.channel ?? base.channel,
      sentAt: u.sentAt !== undefined ? u.sentAt : base.sentAt,
      status: u.status ?? base.status,
      followUpAt: u.followUpAt !== undefined ? u.followUpAt : base.followUpAt,
      notes: u.notes !== undefined ? u.notes.slice(0, 2000) : base.notes,
      updatedAt: now,
    };
    if (idx >= 0) out[idx] = next; else out.push(next);
  }
  return out;
}

/** Applies a patch to the current tracking. Pure, so it can be tested without a database. */
export function applyTrackingPatch(cur: Tracking, patch: TrackingPatch, now = new Date()): Tracking {
  let status = patch.status !== undefined ? patch.status : cur.status;
  // Queued jobs that reach Applied move straight on to "ready to contact".
  if (patch.status === "applied" && cur.status === "queued") status = "ready_to_contact";
  const next: Tracking = {
    status,
    notes: patch.notes !== undefined ? patch.notes : cur.notes,
    followUpAt: patch.followUpAt !== undefined ? patch.followUpAt : cur.followUpAt,
    appliedAt: cur.appliedAt,
    resumeVersion: patch.resumeVersion !== undefined ? patch.resumeVersion : cur.resumeVersion,
    resumeUrl: patch.resumeUrl !== undefined ? safeUrl(patch.resumeUrl) : cur.resumeUrl,
    confirmed: patch.confirmed !== undefined ? patch.confirmed : cur.confirmed,
    confirmationNote: patch.confirmationNote !== undefined ? patch.confirmationNote : cur.confirmationNote,
    outreach: (patch.outreach?.length || patch.removeOutreachIds?.length)
      ? mergeOutreach(cur.outreach, patch.outreach, patch.removeOutreachIds, now.toISOString())
      : cur.outreach,
  };
  if (patch.appliedOn !== undefined) next.appliedAt = patch.appliedOn ? `${patch.appliedOn}T12:00:00.000Z` : null;
  else if ((status === "applied" || status === "ready_to_contact") && !cur.appliedAt) next.appliedAt = now.toISOString();
  return next;
}

/** Earliest follow-up date across the job and its contacts that still wait on an answer. */
export function nextFollowUp(t: Tracking): string | null {
  const open = t.outreach.filter((o) => o.status === "pending" || o.status === "accepted" || o.status === "drafted").map((o) => o.followUpAt);
  const all = [t.followUpAt, ...open].filter((d): d is string => !!d).sort();
  return all[0] ?? null;
}

export function outreachCounts(t: Tracking) {
  const c = { total: t.outreach.length, drafted: 0, sent: 0, pending: 0, accepted: 0, replied: 0, other: 0 };
  for (const o of t.outreach) {
    if (o.status === "drafted") { c.drafted++; continue; }
    c.sent++;
    if (o.status === "pending") c.pending++;
    else if (o.status === "accepted") c.accepted++;
    else if (o.status === "replied" || o.status === "meeting") c.replied++;
    else c.other++;
  }
  return c;
}

export async function setTracking(store: Store, ctx: Ctx, jobId: string, patch: TrackingPatch): Promise<Tracking | null> {
  if (!(store instanceof SupabaseStore)) throw new Error("Tracking requires Supabase (not available in demo mode)");
  const job = await store.getJob(ctx, jobId);
  if (!job) return null;

  const cur = readTracking(job.normalized);
  const next = applyTrackingPatch(cur, patch);
  const becameApplied = !!next.appliedAt && !cur.appliedAt;

  // Only the `tracking` key is replaced; every other field of normalized is kept as it was.
  const { error } = await store.sb.from("jobs")
    .update({ normalized: { ...(job.normalized as object), tracking: next } })
    .eq("tenant_id", ctx.tenantId).eq("user_id", ctx.userId).eq("id", jobId);
  if (error) throw new Error(`setTracking: ${error.message}`);

  const stage = next.status ? STAGE_FOR[next.status] : undefined;
  if (stage && patch.status !== undefined && stage !== job.stage) await store.setJobStage(ctx, jobId, stage);

  if (becameApplied) {
    const { app } = await store.getOrCreateApplication(ctx, jobId);
    if (!app.confirmed) { // never overwrite real confirmation evidence recorded by the apply worker
      await store.updateApplication(ctx, app.id, {
        status: "succeeded", confirmed: true, submittedAt: next.appliedAt,
        evidence: { kind: "user_attested", detail: next.confirmationNote || "Marked as applied by you" },
      });
    }
  }
  if (next.status !== cur.status)
    await store.logEvent(ctx, "job.tracking_status", "job", jobId, { from: cur.status, to: next.status });
  return next;
}

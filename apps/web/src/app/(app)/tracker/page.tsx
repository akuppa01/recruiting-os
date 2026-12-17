import Link from "next/link";
import { Badge, Empty, PageHeader, type Tone } from "@/components/ui";
import { getTrackedJobs, isDemoMode, type JobView } from "@/lib/data";
import { nextFollowUp, outreachCounts, type OutreachEntry, type Tracking } from "@/lib/tracking";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: Tone }> = {
  saved: { label: "Saved", tone: "neutral" }, queued: { label: "Queued", tone: "neutral" }, applied: { label: "Applied", tone: "good" },
  ready_to_contact: { label: "Applied, reach out", tone: "good" }, interviewing: { label: "Interviewing", tone: "good" },
  offer: { label: "Offer", tone: "good" }, rejected: { label: "Rejected", tone: "bad" },
};
const O_STATUS: Record<OutreachEntry["status"], { label: string; tone: Tone }> = {
  drafted: { label: "Drafted", tone: "neutral" }, pending: { label: "Pending", tone: "warn" }, accepted: { label: "Accepted", tone: "good" },
  replied: { label: "Replied", tone: "good" }, meeting: { label: "Meeting set", tone: "good" }, no_reply: { label: "No reply", tone: "neutral" },
  declined: { label: "Declined", tone: "bad" },
};
const CHANNEL: Record<OutreachEntry["channel"], string> = { linkedin: "LinkedIn note", linkedin_inmail: "LinkedIn InMail", email: "Email", referral: "Referral", other: "Other" };

const day = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "–");
const today = () => new Date().toISOString().slice(0, 10);

type Row = JobView & { tracking: Tracking };

function sample(): Row[] {
  const t: Tracking = {
    status: "applied", notes: "Sample row: demo mode only.", followUpAt: null, appliedAt: "2026-12-16T12:00:00.000Z",
    resumeVersion: "targets/sample (v4)", resumeUrl: "", confirmed: true, confirmationNote: "Confirmation email Dec 16", outreach: [
      { id: "c1", name: "Sample Hiring Manager", title: "Director, Product Marketing", channel: "linkedin", sentAt: "2026-12-16", status: "pending", followUpAt: "2026-12-19", notes: "", updatedAt: null },
      { id: "c2", name: "Sample Recruiter", title: "University Recruiter", channel: "email", sentAt: "2026-12-16", status: "accepted", followUpAt: "2026-12-20", notes: "", updatedAt: null },
    ],
  };
  return [{ id: "sample", title: "Product Marketing MBA Intern", company: "Sample Co", location: "Remote", stage: "applied", roleCategory: "product_marketing", score: 80, deadline: null, salary: null, atsKind: "greenhouse", breakdown: null, rationale: null, updatedAt: new Date().toISOString(), applyUrl: null, tracking: t }];
}

export default async function Tracker({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const sp = await searchParams;
  const all = await getTrackedJobs();
  let rows: Row[] = all.filter((j): j is Row => !!j.tracking && (!!j.tracking.status || j.tracking.outreach.length > 0 || !!j.tracking.resumeVersion));
  if (isDemoMode() && rows.length === 0) rows = sample();
  if (sp.show !== "all") rows = rows.filter((r) => r.tracking.status !== "saved" || r.tracking.outreach.length > 0);
  rows.sort((a, b) => (b.tracking.appliedAt ?? "").localeCompare(a.tracking.appliedAt ?? "") || a.company.localeCompare(b.company));

  const t = today();
  const applied = rows.filter((r) => r.tracking.appliedAt).length;
  const contacts = rows.reduce((n, r) => n + outreachCounts(r.tracking).sent, 0);
  const drafted = rows.reduce((n, r) => n + outreachCounts(r.tracking).drafted, 0);
  const waiting = rows.reduce((n, r) => n + outreachCounts(r.tracking).pending, 0);
  const due = rows.filter((r) => { const f = nextFollowUp(r.tracking); return f && f <= t; }).length;

  return (
    <>
      <PageHeader title="Application tracker" lede="Every application, the resume used, whether it was confirmed, and who you reached out to at the company." />
      <dl className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        {[["Applications", applied], ["Messages sent", contacts], ["Drafted, not sent", drafted], ["Waiting on a reply", waiting], ["Follow-ups due", due]].map(([k, v]) => (
          <div key={k as string} className="panel p-4"><dt className="text-sm text-soft">{k}</dt><dd className="font-serif text-2xl tabular-nums">{v}</dd></div>
        ))}
      </dl>
      {rows.length === 0 ? <Empty title="Nothing tracked yet" action="Mark a job Applied in the Opportunity Explorer, or send rows to /api/tracking/import." /> : (
        <div className="panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-soft border-b border-mist">
              <tr>
                <th className="p-3 font-normal">Company and role</th><th className="p-3 font-normal">Status</th><th className="p-3 font-normal">Applied</th>
                <th className="p-3 font-normal">Resume</th><th className="p-3 font-normal">Confirmed</th><th className="p-3 font-normal">Outreach</th>
                <th className="p-3 font-normal">Next follow-up</th><th className="p-3 font-normal">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mist">
              {rows.map((r) => {
                const c = outreachCounts(r.tracking);
                const f = nextFollowUp(r.tracking);
                const s = r.tracking.status ? STATUS[r.tracking.status] : null;
                return (
                  <tr key={r.id} className="align-top">
                    <td className="p-3 min-w-[14rem]">
                      {r.id === "sample" ? <span className="font-medium">{r.company}</span> : <Link href={`/explorer?job=${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.company}</Link>}
                      <span className="block text-soft">{r.title}</span>
                      {r.tracking.outreach.length > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-soft">{r.tracking.outreach.length} {r.tracking.outreach.length === 1 ? "person" : "people"}</summary>
                          <ul className="mt-2 space-y-2">
                            {r.tracking.outreach.map((o) => (
                              <li key={o.id} className="border border-mist rounded-board p-2">
                                <div className="flex flex-wrap items-center gap-2"><span className="font-medium mr-auto">{o.name}</span><Badge tone={O_STATUS[o.status].tone}>{O_STATUS[o.status].label}</Badge></div>
                                <p className="text-soft">{o.title ? `${o.title} · ` : ""}{CHANNEL[o.channel]} · sent {day(o.sentAt)}{o.followUpAt ? ` · follow up ${day(o.followUpAt)}` : ""}</p>
                                {o.notes && <p className="mt-1">{o.notes}</p>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </td>
                    <td className="p-3">{s ? <Badge tone={s.tone}>{s.label}</Badge> : "–"}</td>
                    <td className="p-3 whitespace-nowrap">{day(r.tracking.appliedAt)}</td>
                    <td className="p-3">{r.tracking.resumeUrl ? <a href={r.tracking.resumeUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{r.tracking.resumeVersion || "Open resume"}</a> : (r.tracking.resumeVersion || "–")}</td>
                    <td className="p-3">{r.tracking.confirmed ? <Badge tone="good">Yes</Badge> : <Badge tone="neutral">Not yet</Badge>}{r.tracking.confirmationNote && <span className="block text-soft mt-1">{r.tracking.confirmationNote}</span>}</td>
                    <td className="p-3 whitespace-nowrap">{c.total ? <>{c.sent} sent{c.drafted ? `, ${c.drafted} drafted` : ""}<span className="block text-soft">{c.pending} pending · {c.accepted} accepted · {c.replied} replied</span></> : "None yet"}</td>
                    <td className={`p-3 whitespace-nowrap ${f && f <= t ? "text-rust font-medium" : ""}`}>{day(f)}</td>
                    <td className="p-3 max-w-[18rem]">{r.tracking.notes || "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-sm text-soft mt-4">{sp.show === "all" ? <Link href="/tracker" className="underline">Hide saved jobs</Link> : <Link href="/tracker?show=all" className="underline">Show saved jobs too</Link>}</p>
    </>
  );
}

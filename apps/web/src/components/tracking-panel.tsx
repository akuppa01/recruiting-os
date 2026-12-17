"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { OutreachEntry, Tracking } from "@/lib/tracking";

const STATUSES = [
  { id: "saved", label: "Saved" }, { id: "queued", label: "Auto-apply queue" }, { id: "applied", label: "Applied" },
  { id: "ready_to_contact", label: "Ready to contact" }, { id: "interviewing", label: "Interviewing" },
  { id: "offer", label: "Offer" }, { id: "rejected", label: "Rejected" },
] as const;
const CHANNELS = [["linkedin", "LinkedIn note"], ["linkedin_inmail", "LinkedIn InMail"], ["email", "Email"], ["referral", "Referral"], ["other", "Other"]] as const;
const O_STATUSES = [["drafted", "Drafted"], ["pending", "Pending"], ["accepted", "Accepted"], ["replied", "Replied"], ["meeting", "Meeting set"], ["no_reply", "No reply"], ["declined", "Declined"]] as const;

interface Props { jobId: string; applyUrl: string | null; tracking: Tracking | null }

export function TrackingPanel({ jobId, applyUrl, tracking }: Props) {
  const t = tracking;
  const status = t?.status ?? null;
  const router = useRouter();
  const [n, setN] = useState(t?.notes ?? "");
  const [f, setF] = useState(t?.followUpAt ?? "");
  const [ap, setAp] = useState(t?.appliedAt ? t.appliedAt.slice(0, 10) : "");
  const [rv, setRv] = useState(t?.resumeVersion ?? "");
  const [ru, setRu] = useState(t?.resumeUrl ?? "");
  const [cf, setCf] = useState(t?.confirmed ?? false);
  const [cn, setCn] = useState(t?.confirmationNote ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(body: Record<string, unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/jobs/${jobId}/tracking`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(r.status === 401 ? "You're not signed in." : `Save failed (${r.status}).`);
      setMsg(ok); router.refresh();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save."); } finally { setBusy(false); }
  }

  return (
    <div className="mt-5 border-t border-mist pt-4 space-y-4">
      {applyUrl
        ? <a href={applyUrl} target="_blank" rel="noreferrer" className="btn inline-flex">Open application page</a>
        : <p className="text-sm text-soft">No application link was captured for this job.</p>}
      <div>
        <p className="text-sm text-soft mb-2">Status</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Application status">
          {STATUSES.map((s) => (
            <button key={s.id} type="button" disabled={busy} aria-pressed={status === s.id}
              onClick={() => save({ status: status === s.id ? null : s.id }, status === s.id ? "Status cleared." : `Marked ${s.label}.`)}
              className={status === s.id ? "btn" : "btn-quiet"}>{s.label}</button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="ap" className="text-sm text-soft block mb-1">Applied on</label>
          <input id="ap" type="date" value={ap} onChange={(e) => setAp(e.target.value)} className="field" />
        </div>
        <div>
          <label htmlFor="fu" className="text-sm text-soft block mb-1">Follow-up date</label>
          <input id="fu" type="date" value={f} onChange={(e) => setF(e.target.value)} className="field" />
        </div>
      </div>
      <div>
        <label htmlFor="rv" className="text-sm text-soft block mb-1">Resume version used</label>
        <input id="rv" value={rv} onChange={(e) => setRv(e.target.value)} className="field" maxLength={300} placeholder="e.g. targets/anduril (v4)" />
        <input aria-label="Link to the resume file" value={ru} onChange={(e) => setRu(e.target.value)} className="field mt-2" maxLength={1000} placeholder="https:// link to the exact file sent" />
        {t?.resumeUrl && <a href={t.resumeUrl} target="_blank" rel="noreferrer" className="text-sm underline mt-1 inline-block">Open the resume that was sent</a>}
      </div>
      <div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cf} onChange={(e) => setCf(e.target.checked)} /> Company confirmed the application</label>
        <input aria-label="Where the confirmation is" value={cn} onChange={(e) => setCn(e.target.value)} className="field mt-2" maxLength={500} placeholder="e.g. confirmation email Dec 16" />
      </div>
      <div>
        <label htmlFor="nt" className="text-sm text-soft block mb-1">Notes</label>
        <textarea id="nt" rows={3} value={n} onChange={(e) => setN(e.target.value)} className="field py-2" maxLength={5000} />
      </div>
      <div className="flex items-center gap-3">
        <button type="button" className="btn" disabled={busy}
          onClick={() => save({ notes: n, followUpAt: f || null, appliedOn: ap || null, resumeVersion: rv, resumeUrl: ru.trim(), confirmed: cf, confirmationNote: cn }, "Saved.")}>Save details</button>
        <p role="status" className="text-sm text-soft">{msg}</p>
      </div>
      <OutreachEditor outreach={t?.outreach ?? []} busy={busy} save={save} />
    </div>
  );
}

function OutreachEditor({ outreach, busy, save }: { outreach: OutreachEntry[]; busy: boolean; save: (b: Record<string, unknown>, ok: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("linkedin");
  const [sent, setSent] = useState(new Date().toISOString().slice(0, 10));
  const [fu, setFu] = useState("");
  return (
    <div className="border-t border-mist pt-4">
      <p className="text-sm text-soft mb-2">People contacted ({outreach.length})</p>
      <ul className="space-y-2">
        {outreach.map((o) => (
          <li key={o.id} className="border border-mist rounded-board p-2 text-sm">
            <p className="font-medium">{o.name}</p>
            <p className="text-soft">{o.title}{o.title ? " · " : ""}{CHANNELS.find((c) => c[0] === o.channel)?.[1]}{o.sentAt ? ` · sent ${o.sentAt}` : ""}</p>
            <div className="flex flex-wrap gap-2 mt-2">
              <label className="sr-only" htmlFor={`st-${o.id}`}>Status for {o.name}</label>
              <select id={`st-${o.id}`} className="field w-auto" disabled={busy} value={o.status}
                onChange={(e) => save({ outreach: [{ id: o.id, name: o.name, status: e.target.value }] }, `Updated ${o.name}.`)}>
                {O_STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <label className="sr-only" htmlFor={`fu-${o.id}`}>Follow-up for {o.name}</label>
              <input id={`fu-${o.id}`} type="date" className="field w-auto" disabled={busy} defaultValue={o.followUpAt ?? ""}
                onBlur={(e) => { if ((e.target.value || null) !== o.followUpAt) void save({ outreach: [{ id: o.id, name: o.name, followUpAt: e.target.value || null }] }, `Follow-up set for ${o.name}.`); }} />
            </div>
            {o.notes && <p className="mt-1">{o.notes}</p>}
          </li>
        ))}
      </ul>
      <form className="mt-3 grid grid-cols-2 gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void save({ outreach: [{ name, title, channel, sentAt: sent || null, status: "pending", followUpAt: fu || null }] }, `Added ${name}.`).then(() => { setName(""); setTitle(""); setFu(""); }); }}>
        <input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="field col-span-2" maxLength={200} />
        <input aria-label="Title" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} className="field col-span-2" maxLength={300} />
        <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} className="field">{CHANNELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input aria-label="Date sent" type="date" value={sent} onChange={(e) => setSent(e.target.value)} className="field" />
        <input aria-label="Follow-up date" type="date" value={fu} onChange={(e) => setFu(e.target.value)} className="field" />
        <button className="btn" disabled={busy || !name.trim()}>Add person</button>
      </form>
    </div>
  );
}

# Application tracker

Page: `/tracker` (nav: Application Tracker). Edit one job in the Opportunity Explorer side panel.

Data lives in `jobs.normalized.tracking` (no schema change). Fields: `status`, `appliedAt`, `followUpAt`, `notes`,
`resumeVersion`, `confirmed`, `confirmationNote`, `outreach[]` (`id, name, title, channel, sentAt, status, followUpAt, notes`).
Outreach channels: linkedin, linkedin_inmail, email, referral, other. Statuses: drafted, pending, accepted, replied, meeting, no_reply, declined.

## API (signed-in session cookie, or `Authorization: Bearer <api token>`)
- `GET /api/tracking` -> every tracked job with its tracking.
- `PUT /api/jobs/:id/tracking` -> patch one job. Body: any of `status, notes, followUpAt, appliedOn (YYYY-MM-DD), resumeVersion,
  confirmed, confirmationNote, outreach: [...], removeOutreachIds: [...]`.
- `POST /api/tracking/import` -> `{ dryRun?, items: [{ jobId?, company, title, link?, create?, tracking: <same patch> }] }`.
  Matches by jobId, else company + title; creates the job when nothing matches (unless `create: false`).
  Returns `updated | created | not_found | ambiguous | error` per item.

Outreach entries are upserted by `id`, else by name + channel, and are never removed unless listed in `removeOutreachIds`.

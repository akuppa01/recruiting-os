import { describe, expect, it } from "vitest";
import { applyTrackingPatch, EMPTY_TRACKING, mergeOutreach, nextFollowUp, outreachCounts, readTracking } from "../src/lib/tracking";
import { companyMatches, matchJob, titleSimilarity } from "../src/lib/tracking-import";

const now = new Date("2026-12-16T20:00:00Z");

describe("tracking", () => {
  it("reads old tracking records without the new fields", () => {
    const t = readTracking({ tracking: { status: "applied", notes: "x", followUpAt: null, appliedAt: "2026-12-01T00:00:00Z" } });
    expect(t).toMatchObject({ status: "applied", notes: "x", resumeVersion: "", confirmed: false, outreach: [] });
  });

  it("sets applied date, resume and confirmation", () => {
    const t = applyTrackingPatch({ ...EMPTY_TRACKING, outreach: [] }, { status: "applied", appliedOn: "2026-12-16", resumeVersion: "targets/anduril (v4)", confirmed: true, confirmationNote: "email" }, now);
    expect(t.appliedAt).toBe("2026-12-16T12:00:00.000Z");
    expect(t).toMatchObject({ status: "applied", resumeVersion: "targets/anduril (v4)", confirmed: true });
  });

  it("upserts outreach by name and channel and never drops entries", () => {
    let o = mergeOutreach([], [{ name: "Jane Doe", channel: "linkedin", sentAt: "2026-12-16" }, { name: "Raj P", channel: "linkedin" }], [], now.toISOString());
    expect(o.map((x) => x.id)).toEqual(["c1", "c2"]);
    o = mergeOutreach(o, [{ name: "jane doe", channel: "linkedin", status: "accepted" }, { name: "New Person", channel: "email" }], [], now.toISOString());
    expect(o).toHaveLength(3);
    expect(o[0]).toMatchObject({ name: "jane doe", status: "accepted", sentAt: "2026-12-16" });
    expect(o[2]!.id).toBe("c3");
    expect(mergeOutreach(o, [], ["c2"])).toHaveLength(2);
  });

  it("finds the next follow-up among open contacts and counts statuses", () => {
    const t = applyTrackingPatch({ ...EMPTY_TRACKING, outreach: [] }, { followUpAt: "2026-12-22", outreach: [
      { name: "A", channel: "linkedin", status: "pending", followUpAt: "2026-12-19" },
      { name: "B", channel: "linkedin", status: "replied", followUpAt: "2026-12-17" },
      { name: "C", channel: "email", status: "accepted" },
    ] }, now);
    expect(nextFollowUp(t)).toBe("2026-12-19");
    expect(outreachCounts(t)).toEqual({ total: 3, drafted: 0, sent: 3, pending: 1, accepted: 1, replied: 1, other: 0 });
  });
});

describe("import matching", () => {
  const jobs = [
    { id: "1", company: "Anduril Industries", title: "2027 Product Marketing Intern" },
    { id: "2", company: "TikTok", title: "Integrated Marketing & Promotion Manager Intern (TikTok Shop - Operations) - 2027 Summer (MBA)" },
    { id: "3", company: "TikTok", title: "Affiliate Marketing Intern (TikTok Shop) - 2027 Summer (MBA)" },
    { id: "4", company: "Conagra Brands", title: "Summer 2027 - Brand Management Internship" },
  ];
  it("matches company names with and without suffixes", () => {
    expect(companyMatches("Anduril", "Anduril Industries")).toBe(true);
    expect(companyMatches("Conagra Brands", "Conagra")).toBe(true);
    expect(companyMatches("Intuit", "Anduril")).toBe(false);
  });
  it("picks the right role at a company with two roles", () => {
    expect(titleSimilarity("Product Marketing Intern", "2027 Product Marketing Intern")).toBe(1);
    expect(matchJob(jobs, "Anduril", "2027 Product Marketing Intern")).toMatchObject({ id: "1" });
    expect(matchJob(jobs, "TikTok", "Affiliate Marketing Intern (TikTok Shop)")).toMatchObject({ id: "3" });
    expect(matchJob(jobs, "Conagra", "Summer 2027 Brand Management Internship")).toMatchObject({ id: "4" });
    expect(matchJob(jobs, "Intuit", "Product Marketing Intern")).toBeNull();
  });
});

describe("resume link", () => {
  it("keeps only https links", () => {
    expect(applyTrackingPatch({ ...EMPTY_TRACKING, outreach: [] }, { resumeUrl: "https://drive.google.com/file/d/x/view" }).resumeUrl).toBe("https://drive.google.com/file/d/x/view");
    expect(applyTrackingPatch({ ...EMPTY_TRACKING, outreach: [] }, { resumeUrl: "javascript:alert(1)" }).resumeUrl).toBe("");
    expect(readTracking({ tracking: { resumeUrl: "http://x.com" } }).resumeUrl).toBe("");
  });
});

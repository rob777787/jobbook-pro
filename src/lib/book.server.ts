/**
 * Server-only book storage, plan access, and real email (Resend). Never import
 * from client code; server functions load this with a dynamic import.
 */
import { getSql } from "./db";
import { randomBytes } from "node:crypto";
import {
  type Book,
  type Invoice,
  type PayMethod,
  type Send,
  type SendKind,
  dueStatus,
  e164,
  invoiceNo,
  nextChase,
  isEmail,
  money,
  normalize,
  payMethodLabel,
  safeHttpUrl,
  sampleBook,
  uid,
} from "./jobbook";
import { type MailContent, invoiceMail, ownerList, ownerMail, reminderMail } from "./mail-content";

const env = (key: string) => {
  const v = process.env[key]?.trim();
  return v || undefined;
};

export function mailReady() {
  return Boolean(env("RESEND_API_KEY"));
}

export const MAIL_NOT_SET_UP = "Email is not set up on this server yet, so nothing was sent.";
const TEST_SENDER = "onboarding@resend.dev";
export const DEFAULT_TIME_ZONE = "America/Los_Angeles";

// ── From-address ────────────────────────────────────────────────────────────

const domainOf = (address: string) => address.trim().toLowerCase().split("@")[1] ?? "";

type DomainCheck = { at: number; verified: boolean | null };
const domainCache = new Map<string, DomainCheck>();

/** Is this domain verified in Resend? null when the key can't list domains (sending-only key). */
async function domainVerified(domain: string): Promise<boolean | null> {
  const hit = domainCache.get(domain);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.verified;
  let verified: boolean | null = null;
  try {
    const res = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}` },
    });
    if (res.ok) {
      const body = (await res.json()) as { data?: { name?: string; status?: string }[] };
      verified = (body.data ?? []).some((d) => d.name?.toLowerCase() === domain && d.status === "verified");
    }
  } catch {
    verified = null;
  }
  domainCache.set(domain, { at: Date.now(), verified });
  return verified;
}

export type FromStatus = {
  mode: "own" | "test" | "off";
  /** The address mail goes out from. */
  address: string;
  /** One plain sentence for the owner. */
  note: string;
};

/** Where this owner's mail comes from, and the sentence that explains it. */
export async function fromStatus(book: Pick<Book, "fromEmail">): Promise<FromStatus> {
  if (!mailReady()) return { mode: "off", address: "", note: "Email is not set up on this server yet, so nothing can go out." };
  const configured = env("RESEND_FROM_EMAIL");
  const testNote =
    "Email still sends from the test sender, so it only arrives at the Resend signup address.";
  if (!configured || !isEmail(configured)) return { mode: "test", address: TEST_SENDER, note: testNote };
  const domain = domainOf(configured);
  const verified = await domainVerified(domain);
  if (verified === false) {
    return {
      mode: "test",
      address: TEST_SENDER,
      note: `${domain} is not verified in Resend yet. ${testNote}`,
    };
  }
  const wanted = (book.fromEmail ?? "").trim();
  const address = isEmail(wanted) && domainOf(wanted) === domain ? wanted : configured;
  const mismatch = isEmail(wanted) && domainOf(wanted) !== domain;
  return {
    mode: "own",
    address,
    note: mismatch
      ? `Only addresses at ${domain} can send, so mail comes from ${address}.`
      : `Mail comes from ${address}.`,
  };
}

function displayName(shop: string) {
  return (shop || "Jobbook").replace(/[<>",;:@\\]/g, "").trim().slice(0, 60) || "Jobbook";
}

type MailResult = { status: "accepted" | "failed"; providerId?: string; error?: string };

/** One real send through Resend. Returns what Resend answered; never pretends. */
export async function sendMail(to: string, mail: MailContent, book: Book, replyTo?: string): Promise<MailResult> {
  const key = env("RESEND_API_KEY");
  if (!key) return { status: "failed", error: MAIL_NOT_SET_UP };
  const from = await fromStatus(book);
  const name = from.mode === "own" ? displayName(book.shop) : `${displayName(book.shop)} via Jobbook`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${name} <${from.address}>`,
        to: [to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(replyTo && isEmail(replyTo) ? { reply_to: replyTo } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok && body.id) return { status: "accepted", providerId: body.id };
    const message = body.message ?? `Resend answered ${res.status}.`;
    if (/verify a domain|testing emails/i.test(message)) {
      return {
        status: "failed",
        error: "Resend turned it down: until a domain is verified, it only delivers to the Resend signup email.",
      };
    }
    if (/domain is not verified|not verified/i.test(message)) domainCache.delete(domainOf(from.address));
    return { status: "failed", error: `Resend turned it down: ${message}` };
  } catch (err) {
    return { status: "failed", error: `Could not reach Resend: ${err instanceof Error ? err.message : "network error"}` };
  }
}

// ── Plan: free first stretch, then $29 a month ───────────────────────────────

export const TRIAL_DAYS = 14;

export type Access = {
  state: "trial" | "active" | "locked";
  /** When the free stretch ends (ISO). */
  trialEndsAt: string;
  /** Stripe status when there is a subscription. */
  status: string | null;
  /** Checkout link for this owner, or null when Stripe isn't set up. */
  payUrl: string | null;
};

function payUrlFor(userId: string, email: string | null) {
  const link = env("STRIPE_PAYMENT_LINK");
  if (!link) return null;
  const u = new URL(link);
  u.searchParams.set("client_reference_id", userId);
  if (email) u.searchParams.set("prefilled_email", email);
  return u.toString();
}

export async function accessFor(userId: string): Promise<Access> {
  const sql = await getSql();
  const rows = await sql<{ created: string | Date; email: string | null; status: string | null }>`
    select u."createdAt" as created, u.email, s.status
    from "user" u left join jobbook_subscriptions s on s.user_id = u.id
    where u.id = ${userId}`;
  const row = rows[0];
  const created = row ? new Date(row.created) : new Date();
  const trialEnds = new Date(created.getTime() + TRIAL_DAYS * 86400000);
  const status = row?.status ?? null;
  const state: Access["state"] =
    status === "active" ? "active" : Date.now() < trialEnds.getTime() ? "trial" : "locked";
  return { state, trialEndsAt: trialEnds.toISOString(), status, payUrl: payUrlFor(userId, row?.email ?? null) };
}

export class BookLockedError extends Error {
  constructor() {
    super("Your free stretch is over. Start the $29 a month plan to open the book again.");
    this.name = "BookLockedError";
  }
}

async function requireOpen(userId: string) {
  const access = await accessFor(userId);
  if (access.state === "locked") throw new BookLockedError();
  return access;
}

/** Called by the Stripe webhook. Only Stripe's signed events reach this. */
export async function recordSubscription(input: {
  userId?: string | null;
  subscriptionId: string;
  customerId?: string | null;
  status: string;
}) {
  const sql = await getSql();
  if (input.userId) {
    const exists = await sql<{ id: string }>`select id from "user" where id = ${input.userId}`;
    if (!exists[0]) return false;
    await sql`
      insert into jobbook_subscriptions (user_id, status, stripe_customer_id, stripe_subscription_id, updated_at)
      values (${input.userId}, ${input.status}, ${input.customerId ?? null}, ${input.subscriptionId}, now())
      on conflict (user_id) do update set status = excluded.status,
        stripe_customer_id = coalesce(excluded.stripe_customer_id, jobbook_subscriptions.stripe_customer_id),
        stripe_subscription_id = excluded.stripe_subscription_id, updated_at = now()`;
    return true;
  }
  const rows = await sql<{ user_id: string }>`
    update jobbook_subscriptions set status = ${input.status}, updated_at = now()
    where stripe_subscription_id = ${input.subscriptionId} returning user_id`;
  return rows.length > 0;
}

// ── Book storage ─────────────────────────────────────────────────────────────

export async function readBook(userId: string): Promise<{ book: Book; updatedAt: string } | null> {
  const sql = await getSql();
  const rows = await sql<{ data: unknown; updated_at: string | Date }>`
    select data, updated_at from jobbook_books where user_id = ${userId}`;
  const row = rows[0];
  if (!row) return null;
  const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
  const book = normalize(data as Partial<Book>);
  if (!book) return null;
  return { book, updatedAt: new Date(row.updated_at).toISOString() };
}

/** For other server modules that add to the server-kept logs (sends). */
export async function writeBookForServer(userId: string, book: Book) {
  return writeBook(userId, book);
}

async function writeBook(userId: string, book: Book) {
  const sql = await getSql();
  const rows = await sql<{ updated_at: string | Date }>`
    insert into jobbook_books (user_id, data, updated_at)
    values (${userId}, ${JSON.stringify(book)}::jsonb, now())
    on conflict (user_id) do update set data = excluded.data, updated_at = now()
    returning updated_at`;
  return new Date(rows[0].updated_at).toISOString();
}

/**
 * Save what the phone sent. Email logs are the server's record: whatever the
 * client says about sends is ignored and the stored log is kept, so a stale tab
 * can't erase a send and nothing can fake one.
 */
export async function saveBook(userId: string, incoming: unknown) {
  await requireOpen(userId);
  const next = normalize(incoming as Partial<Book>);
  if (!next) throw new Error("That book could not be read.");
  const current = await readBook(userId);
  const kept = new Map<string, Invoice>();
  for (const inv of current?.book.invoices ?? []) kept.set(inv.id, inv);
  next.invoices = next.invoices.map((inv) => {
    const old = kept.get(inv.id);
    return {
      ...inv,
      sends: old?.sends ?? [],
      claims: old?.claims ?? [],
      // A pay link never changes once made, so a link already sent keeps working.
      token: old?.token ?? inv.token,
    };
  });
  const updatedAt = await writeBook(userId, next);
  return { book: next, updatedAt };
}

/** First load for an account: the phone's saved book if it sent one, else the sample. */
export async function startBook(userId: string, fromPhone: unknown) {
  const existing = await readBook(userId);
  if (existing) return { ...existing, imported: false };
  const phoneBook = normalize(fromPhone as Partial<Book>);
  const book = phoneBook ?? sampleBook();
  // A phone book never carries real send logs yet; start them empty.
  book.invoices = book.invoices.map((inv) => ({ ...inv, sends: [], claims: [] }));
  const updatedAt = await writeBook(userId, book);
  return { book, updatedAt, imported: Boolean(phoneBook) };
}

/** Email invoice / Send reminder: only ever to the customer email on that job, only when the owner presses it. */
export async function emailCustomer(userId: string, invoiceId: string, kind: SendKind) {
  await requireOpen(userId);
  const current = await readBook(userId);
  if (!current) throw new Error("No book saved yet.");
  const { book } = current;
  const inv = book.invoices.find((i) => i.id === invoiceId);
  if (!inv) throw new Error("That job is not in the book anymore.");
  if (inv.paid) throw new Error("That job is already marked paid.");
  const to = (inv.email ?? "").trim();
  if (!isEmail(to)) throw new Error("Add the customer's email to this job first.");
  if (!mailReady()) return { ok: false as const, error: MAIL_NOT_SET_UP, book, updatedAt: current.updatedAt };

  const last = inv.sends.filter((x) => x.kind === kind && x.status === "accepted").at(-1);
  if (last && Date.now() - new Date(last.at).getTime() < 60_000) {
    return { ok: false as const, error: "That just went out. Wait a minute before sending it again.", book, updatedAt: current.updatedAt };
  }

  const withToken = await ensurePayToken(userId, invoiceId);
  const link = withToken ? payPageUrl(withToken) : null;
  const mail = kind === "invoice" ? invoiceMail(book, inv, link) : reminderMail(book, inv, link);
  const result = await sendMail(to, mail, book, book.ownerEmail);
  const send: Send = {
    id: uid(),
    kind,
    at: new Date().toISOString(),
    to,
    status: result.status,
    ...(result.error ? { error: result.error } : {}),
    ...(result.providerId ? { providerId: result.providerId } : {}),
  };
  // Re-read right before writing so a save that landed while Resend answered isn't lost.
  const fresh = (await readBook(userId))?.book ?? book;
  fresh.invoices = fresh.invoices.map((i) => (i.id === invoiceId ? { ...i, sends: [...i.sends, send] } : i));
  const updatedAt = await writeBook(userId, fresh);
  return result.status === "accepted"
    ? { ok: true as const, send, book: fresh, updatedAt }
    : { ok: false as const, error: result.error ?? "It did not send.", send, book: fresh, updatedAt };
}

// ── Owner notes ──────────────────────────────────────────────────────────────

export type OwnerNote = {
  at: string;
  to: string;
  status: "accepted" | "failed" | "skipped";
  error: string | null;
  kind: string;
};

export async function ownerNotes(userId: string, limit = 6): Promise<OwnerNote[]> {
  const sql = await getSql();
  const rows = await sql<{ sent_at: string | Date; to_addr: string; status: string; error: string | null; kind: string }>`
    select sent_at, to_addr, status, error, kind from jobbook_owner_notes
    where user_id = ${userId} order by sent_at desc limit ${limit}`;
  return rows.map((r) => ({
    at: new Date(r.sent_at).toISOString(),
    to: r.to_addr,
    status: r.status === "accepted" ? "accepted" : r.status === "skipped" ? "skipped" : "failed",
    error: r.error,
    kind: r.kind,
  }));
}

function asList(raw: unknown): string[] | null {
  if (raw == null) return null;
  const v = typeof raw === "string" ? JSON.parse(raw) : raw;
  return Array.isArray(v) ? (v as string[]) : null;
}

/** The owner's local calendar day and hour in their time zone. */
export function localClock(timeZone: string, now = new Date()) {
  let tz = timeZone || DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = DEFAULT_TIME_ZONE;
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), timeZone: tz };
}

/**
 * The owner's list. Goes ONLY to book.ownerEmail, never a customer.
 * - "morning": the daily note. Sent only if something is unpaid or a job was
 *   marked paid since the last note; otherwise logged as skipped.
 * - "asked": the owner pressed "Email me this list now"; always sends.
 */
export async function sendOwnerList(userId: string, mode: "morning" | "asked", localDay: string | null = null) {
  await requireOpen(userId);
  const current = await readBook(userId);
  if (!current) return { sent: false, reason: "No book saved yet." };
  const { book } = current;
  const to = book.ownerEmail.trim();
  if (!isEmail(to)) return { sent: false, reason: "Save your own email first." };
  if (!mailReady()) return { sent: false, reason: MAIL_NOT_SET_UP };

  const sql = await getSql();
  const prev = await sql<{ flagged_ids: unknown; paid_ids: unknown }>`
    select flagged_ids, paid_ids from jobbook_owner_notes
    where user_id = ${userId} and status = 'accepted' order by sent_at desc limit 1`;
  const flagged = asList(prev[0]?.flagged_ids) ?? [];
  const lastPaid = prev[0] ? asList(prev[0].paid_ids) : null;
  const list = ownerList(book, { flagged, paidIds: lastPaid });

  const log = (status: string, error: string | null, providerId: string | null, flaggedIds: string[], paidIds: string[]) => sql`
    insert into jobbook_owner_notes (id, user_id, kind, to_addr, status, error, provider_id, flagged_ids, paid_ids, local_day)
    values (${uid()}, ${userId}, ${mode}, ${to}, ${status}, ${error}, ${providerId},
            ${JSON.stringify(flaggedIds)}::jsonb, ${JSON.stringify(paidIds)}::jsonb, ${localDay})`;

  if (mode === "morning") {
    const unpaid = list.late.length + list.waiting.length;
    if (unpaid === 0 && list.paidSince.length === 0) {
      await log("skipped", "Nothing unpaid and nobody paid since the last note.", null, flagged, lastPaid ?? []);
      return { sent: false, reason: "Nothing to report." };
    }
  }

  const result = await sendMail(to, ownerMail(book, list), book);
  const ok = result.status === "accepted";
  await log(
    result.status,
    result.error ?? null,
    result.providerId ?? null,
    ok ? [...new Set([...flagged, ...list.late.map((i) => i.id)])] : flagged,
    ok ? list.paidIds : (lastPaid ?? []),
  );
  return ok ? { sent: true, reason: null } : { sent: false, reason: result.error ?? "It did not send." };
}

/**
 * The scheduled run. Supabase pg_cron calls /api/cron/morning every hour
 * (job "jobbook-morning" in the Jobbook database), and Vercel Cron calls it once
 * a day as a backup. Each owner gets one morning note per local day,
 * at 7 AM in their time zone, or on the first run after 7 AM if the timer was
 * late. A run by hand after 7 AM sends any note that hasn't gone out today.
 */
export async function runMorningLists(now = new Date()) {
  const sql = await getSql();
  const rows = await sql<{ user_id: string; tz: string | null }>`
    select user_id, data->>'timeZone' as tz from jobbook_books where coalesce(data->>'ownerEmail', '') <> ''`;
  const result = { owners: rows.length, sent: 0, skipped: 0, notYet: 0, done: 0, locked: 0, failed: 0 };
  for (const { user_id, tz } of rows) {
    try {
      const clock = localClock(tz ?? "", now);
      if (clock.hour < 7) {
        result.notYet += 1;
        continue;
      }
      const already = await sql<{ n: number }>`
        select count(*)::int as n from jobbook_owner_notes
        where user_id = ${user_id} and kind = 'morning' and local_day = ${clock.day}`;
      if (already[0]?.n) {
        result.done += 1;
        continue;
      }
      const access = await accessFor(user_id);
      if (access.state === "locked") {
        result.locked += 1;
        continue;
      }
      const r = await sendOwnerList(user_id, "morning", clock.day);
      if (r.sent) result.sent += 1;
      else if (r.reason === "Nothing to report.") result.skipped += 1;
      else result.failed += 1;
    } catch (err) {
      result.failed += 1;
      console.error("[morning] owner note failed", err);
    }
  }
  return result;
}

// ── Automatic chase: 7, 14 and 30 days past due ─────────────────────────────

/** Texting is on only when all three Twilio settings are in the environment. */
export function textReady() {
  return Boolean(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM_NUMBER"));
}

export const TEXT_NOT_SET_UP = "Texting is not set up on this server yet, so no text went out.";

/** One real text through Twilio. Returns what Twilio answered; never pretends. */
async function sendText(to: string, body: string): Promise<MailResult> {
  const sid = env("TWILIO_ACCOUNT_SID");
  const token = env("TWILIO_AUTH_TOKEN");
  const from = env("TWILIO_FROM_NUMBER");
  if (!sid || !token || !from) return { status: "failed", error: TEXT_NOT_SET_UP };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
    });
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (res.ok && data.sid) return { status: "accepted", providerId: data.sid };
    return { status: "failed", error: `Twilio turned it down: ${data.message ?? `answered ${res.status}`}` };
  } catch (err) {
    return { status: "failed", error: `Could not reach Twilio: ${err instanceof Error ? err.message : "network error"}` };
  }
}

function chaseText(book: Book, inv: Invoice, days: number, link: string | null) {
  const first = inv.customer.split(" ")[0] || inv.customer;
  const shop = book.shop || "us";
  return `Hi ${first}, a reminder from ${shop}: ${money(inv.amount)} for ${inv.job} is ${days} days past due.${
    link ? ` See it and pay: ${link}` : ""
  }${book.phone ? ` Questions: ${book.phone}.` : ""} Reply STOP to stop these texts.`;
}

/** Hours (owner's local time) when automatic reminders may go out. */
const CHASE_HOURS = { from: 9, until: 18 };

/**
 * For every owner who turned on automatic reminders: each unpaid job that has
 * reached 7, 14 or 30 days past due gets one reminder with its pay link, by email
 * if the job has an email and by text if it has a phone and texting is set up.
 * Stops once the job is marked paid or the customer says they paid. Every try is
 * logged on the job, accepted or not.
 */
export async function runChases(now = new Date()) {
  const sql = await getSql();
  const rows = await sql<{ user_id: string; tz: string | null }>`
    select user_id, data->>'timeZone' as tz from jobbook_books where data->>'autoChase' = 'true'`;
  const result = { owners: rows.length, sent: 0, failed: 0, outsideHours: 0, locked: 0 };
  for (const { user_id, tz } of rows) {
    try {
      const clock = localClock(tz ?? "", now);
      if (clock.hour < CHASE_HOURS.from || clock.hour >= CHASE_HOURS.until) {
        result.outsideHours += 1;
        continue;
      }
      if ((await accessFor(user_id)).state === "locked") {
        result.locked += 1;
        continue;
      }
      const current = await readBook(user_id);
      if (!current || current.book.sample) continue;
      const due = current.book.invoices.flatMap((inv) => {
        const step = nextChase(inv, now);
        return step ? [{ inv, step }] : [];
      });
      for (const { inv, step } of due) {
        const token = await ensurePayToken(user_id, inv.id);
        const link = token ? payPageUrl(token) : null;
        const book = (await readBook(user_id))?.book ?? current.book;
        const sends: Send[] = [];
        const at = () => new Date().toISOString();
        const email = (inv.email ?? "").trim();
        const phone = e164(inv.phone);
        if (isEmail(email)) {
          const r = mailReady()
            ? await sendMail(email, reminderMail(book, inv, link, now), book, book.ownerEmail)
            : { status: "failed" as const, error: MAIL_NOT_SET_UP };
          sends.push({ id: uid(), kind: "reminder", at: at(), to: email, status: r.status, auto: step, channel: "email",
            ...(r.error ? { error: r.error } : {}), ...(r.providerId ? { providerId: r.providerId } : {}) });
        }
        if (phone) {
          const r = await sendText(phone, chaseText(book, inv, dueStatus(inv, now).past, link));
          sends.push({ id: uid(), kind: "reminder", at: at(), to: phone, status: r.status, auto: step, channel: "text",
            ...(r.error ? { error: r.error } : {}), ...(r.providerId ? { providerId: r.providerId } : {}) });
        }
        if (!sends.length) {
          sends.push({ id: uid(), kind: "reminder", at: at(), to: "", status: "failed", auto: step,
            error: "No customer email or phone on this job, so the automatic reminder had nowhere to go." });
        }
        const fresh = (await readBook(user_id))?.book ?? book;
        fresh.invoices = fresh.invoices.map((i) => (i.id === inv.id ? { ...i, sends: [...i.sends, ...sends] } : i));
        await writeBook(user_id, fresh);
        if (sends.some((x) => x.status === "accepted")) result.sent += 1;
        else result.failed += 1;
      }
    } catch (err) {
      result.failed += 1;
      console.error("[chase] owner failed", err);
    }
  }
  return result;
}

// ── Pay page ────────────────────────────────────────────────────────────────

export function appUrl() {
  return (env("BETTER_AUTH_URL") ?? "https://jobbook-pro-rob777787s-projects.vercel.app").replace(/\/+$/, "");
}

export function payPageUrl(token: string) {
  return `${appUrl()}/pay/${token}`;
}

/** Give a job its pay-page token if it has none yet. Returns the token. */
export async function ensurePayToken(userId: string, invoiceId: string): Promise<string | null> {
  const current = await readBook(userId);
  const inv = current?.book.invoices.find((i) => i.id === invoiceId);
  if (!current || !inv) return null;
  if (inv.token) return inv.token;
  const token = randomBytes(18).toString("base64url").replace(/_/g, "-");
  current.book.invoices = current.book.invoices.map((i) => (i.id === invoiceId ? { ...i, token } : i));
  await writeBook(userId, current.book);
  return token;
}

export async function findByToken(token: string): Promise<{ userId: string; book: Book; inv: Invoice } | null> {
  if (!/^[A-Za-z0-9-]{20,80}$/.test(token)) return null;
  const sql = await getSql();
  const rows = await sql<{ user_id: string; data: unknown }>`
    select user_id, data from jobbook_books
    where data->'invoices' @> ${JSON.stringify([{ token }])}::jsonb limit 1`;
  const row = rows[0];
  if (!row) return null;
  const book = normalize((typeof row.data === "string" ? JSON.parse(row.data) : row.data) as Partial<Book>);
  const inv = book?.invoices.find((i) => i.token === token);
  return book && inv ? { userId: row.user_id, book, inv } : null;
}

export type PublicInvoice = {
  shop: string;
  city: string;
  phone: string;
  customer: string;
  job: string;
  amount: number;
  amountText: string;
  billed: string;
  due: string;
  overdueDays: number;
  number: string;
  paid: boolean;
  claimed: PayMethod | null;
  pay: { card: string | null; venmo: string | null; zelle: string | null };
};

/** What the customer sees on the pay page: this one job, nothing else from the book. */
export async function publicInvoice(token: string): Promise<PublicInvoice | null> {
  const found = await findByToken(token);
  if (!found) return null;
  const { book, inv } = found;
  const due = dueStatus(inv);
  return {
    shop: book.shop,
    city: book.city,
    phone: book.phone,
    customer: inv.customer,
    job: inv.job,
    amount: inv.amount,
    amountText: money(inv.amount),
    billed: inv.date,
    due: due.due,
    overdueDays: due.overdue ? due.past : 0,
    number: invoiceNo(inv),
    paid: inv.paid,
    claimed: inv.claims.at(-1)?.method ?? null,
    pay: {
      card: safeHttpUrl(book.payCardUrl),
      venmo: book.payVenmo.trim().replace(/^@/, "") || null,
      zelle: book.payZelle.trim() || null,
    },
  };
}

/**
 * The customer says they paid. This does NOT mark the job paid: it records the
 * claim, shows it on the owner's row, and emails the owner to check and confirm.
 */
export async function claimPaid(token: string, method: PayMethod) {
  const found = await findByToken(token);
  if (!found) return { ok: false, message: "This invoice link is not valid anymore." };
  const { userId, inv } = found;
  if (inv.paid) return { ok: true, message: "This invoice is already marked paid. Thank you." };
  if (inv.claims.length >= 5) return { ok: true, message: "Thanks. The owner already knows you paid." };
  const claim = { id: uid(), at: new Date().toISOString(), method };
  const fresh = (await readBook(userId))?.book;
  if (!fresh) return { ok: false, message: "Something went wrong. Please tell the owner directly." };
  fresh.invoices = fresh.invoices.map((i) => (i.id === inv.id ? { ...i, claims: [...i.claims, claim] } : i));
  await writeBook(userId, fresh);
  const owner = fresh.ownerEmail.trim();
  if (isEmail(owner) && mailReady()) {
    const label = payMethodLabel(method);
    const text = `${inv.customer} says they paid ${money(inv.amount)} for ${inv.job} by ${label}.\n\nCheck your ${label} and, if it arrived, open your book and tap Mark paid.\n${appUrl()}/book\n\nJobbook did not collect this money and has not marked the job paid.`;
    await sendMail(
      owner,
      {
        subject: `${inv.customer} says they paid ${money(inv.amount)} by ${label}`,
        text,
        html: `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;line-height:1.5">${text
          .split("\n")
          .map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;"))
          .join("<br>")}</div>`,
      },
      fresh,
    );
  }
  return { ok: true, message: `Thanks. ${fresh.shop || "The owner"} will check for your ${payMethodLabel(method)} payment and mark it paid.` };
}

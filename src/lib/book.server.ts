/**
 * Server-only book storage and real email (Resend). Never import from client code;
 * server functions load this with a dynamic import.
 */
import { getSql } from "./db";
import { type Book, type Send, type SendKind, isEmail, normalize, sampleBook, uid } from "./jobbook";
import { type MailContent, invoiceMail, listFingerprint, ownerList, ownerMail, reminderMail } from "./mail-content";

const env = (key: string) => {
  const v = process.env[key]?.trim();
  return v || undefined;
};

export function mailReady() {
  return Boolean(env("RESEND_API_KEY"));
}

export const MAIL_NOT_SET_UP = "Email is not set up on this server yet, so nothing was sent.";

type MailResult = { status: "accepted" | "failed"; providerId?: string; error?: string };

function fromAddress(shop: string) {
  const base = env("RESEND_FROM") ?? "onboarding@resend.dev";
  if (base.includes("<")) return base;
  const name = (shop || "Jobbook").replace(/[<>",;:@\\]/g, "").trim().slice(0, 60) || "Jobbook";
  return `${name} via Jobbook <${base}>`;
}

/** One real send through Resend. Returns what Resend answered; never pretends. */
async function sendMail(to: string, mail: MailContent, shop: string, replyTo?: string): Promise<MailResult> {
  const key = env("RESEND_API_KEY");
  if (!key) return { status: "failed", error: MAIL_NOT_SET_UP };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromAddress(shop),
        to: [to],
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        ...(replyTo && isEmail(replyTo) ? { reply_to: replyTo } : {}),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok && body.id) return { status: "accepted", providerId: body.id };
    const message = body.message ?? `Resend answered ${res.status}.`;
    if (/verify a domain|testing emails/i.test(message)) {
      return {
        status: "failed",
        error: "Resend turned it down: until a domain is added, it only delivers to the Resend signup email.",
      };
    }
    return { status: "failed", error: `Resend turned it down: ${message}` };
  } catch (err) {
    return { status: "failed", error: `Could not reach Resend: ${err instanceof Error ? err.message : "network error"}` };
  }
}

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
  const next = normalize(incoming as Partial<Book>);
  if (!next) throw new Error("That book could not be read.");
  const current = await readBook(userId);
  const logs = new Map<string, Send[]>();
  for (const inv of current?.book.invoices ?? []) logs.set(inv.id, inv.sends);
  next.invoices = next.invoices.map((inv) => ({ ...inv, sends: logs.get(inv.id) ?? [] }));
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
  book.invoices = book.invoices.map((inv) => ({ ...inv, sends: [] }));
  const updatedAt = await writeBook(userId, book);
  return { book, updatedAt, imported: Boolean(phoneBook) };
}

/** Email invoice / Send reminder: only ever to the customer email on that job, only when the owner presses it. */
export async function emailCustomer(userId: string, invoiceId: string, kind: SendKind) {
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

  const mail = kind === "invoice" ? invoiceMail(book, inv) : reminderMail(book, inv);
  const result = await sendMail(to, mail, book.shop, book.ownerEmail);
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

export type OwnerNote = {
  at: string;
  to: string;
  status: "accepted" | "failed";
  error: string | null;
  kind: string;
};

export async function lastOwnerNote(userId: string): Promise<OwnerNote | null> {
  const sql = await getSql();
  const rows = await sql<{ sent_at: string | Date; to_addr: string; status: string; error: string | null; kind: string }>`
    select sent_at, to_addr, status, error, kind from jobbook_owner_notes
    where user_id = ${userId} order by sent_at desc limit 1`;
  const r = rows[0];
  if (!r) return null;
  return {
    at: new Date(r.sent_at).toISOString(),
    to: r.to_addr,
    status: r.status === "accepted" ? "accepted" : "failed",
    error: r.error,
    kind: r.kind,
  };
}

/**
 * The owner's list. Goes ONLY to book.ownerEmail. Scheduled runs send only when
 * something is unpaid or paid and the list changed (or a job newly hit 30 days)
 * since the last accepted note; `asked` sends when the owner presses the button.
 */
export async function sendOwnerList(userId: string, mode: "morning" | "asked") {
  const current = await readBook(userId);
  if (!current) return { sent: false, reason: "No book saved yet." };
  const { book } = current;
  const to = book.ownerEmail.trim();
  if (!isEmail(to)) return { sent: false, reason: "Save your own email first." };
  if (!mailReady()) return { sent: false, reason: MAIL_NOT_SET_UP };

  const sql = await getSql();
  const prev = await sql<{ fingerprint: string | null; flagged_ids: unknown }>`
    select fingerprint, flagged_ids from jobbook_owner_notes
    where user_id = ${userId} and status = 'accepted' order by sent_at desc limit 1`;
  const flaggedRaw = prev[0]?.flagged_ids;
  const flagged: string[] = Array.isArray(flaggedRaw)
    ? (flaggedRaw as string[])
    : typeof flaggedRaw === "string"
      ? (JSON.parse(flaggedRaw) as string[])
      : [];
  const list = ownerList(book, flagged);
  const fingerprint = listFingerprint(book);

  if (mode === "morning") {
    const nothing = list.late.length + list.waiting.length + list.paid.length === 0;
    const unchanged = prev[0]?.fingerprint === fingerprint && list.newlyLate.length === 0;
    if (nothing || unchanged) return { sent: false, reason: "Nothing changed since the last list." };
  }

  const result = await sendMail(to, ownerMail(book, list), book.shop);
  const nowFlagged = [...new Set([...flagged, ...list.late.map((i) => i.id)])];
  await sql`
    insert into jobbook_owner_notes (id, user_id, kind, to_addr, status, error, provider_id, fingerprint, flagged_ids)
    values (${uid()}, ${userId}, ${mode}, ${to}, ${result.status}, ${result.error ?? null}, ${result.providerId ?? null},
            ${fingerprint}, ${JSON.stringify(result.status === "accepted" ? nowFlagged : flagged)}::jsonb)`;
  return result.status === "accepted"
    ? { sent: true, reason: null }
    : { sent: false, reason: result.error ?? "It did not send." };
}

/** The scheduled morning run: every owner who saved an email. */
export async function runMorningLists() {
  const sql = await getSql();
  const rows = await sql<{ user_id: string }>`
    select user_id from jobbook_books where coalesce(data->>'ownerEmail', '') <> ''`;
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const { user_id } of rows) {
    try {
      const r = await sendOwnerList(user_id, "morning");
      if (r.sent) sent += 1;
      else if (r.reason === "Nothing changed since the last list.") skipped += 1;
      else failed += 1;
    } catch (err) {
      failed += 1;
      console.error("[morning] owner list failed", err);
    }
  }
  return { owners: rows.length, sent, skipped, failed };
}

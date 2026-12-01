/**
 * Server-only: the business's public page and its before/after photos.
 * Photos live in Postgres (resized on the phone first), so no extra storage
 * service is needed. The public page never shows customer names or amounts.
 */
import { getSql } from "./db";
import {
  MAIL_NOT_SET_UP,
  accessFor,
  appUrl,
  ensurePayToken,
  findByToken,
  mailReady,
  readBook,
  sendMail,
} from "./book.server";
import { type Book, type Invoice, type Send, isEmail, uid } from "./jobbook";

export type PhotoKind = "before" | "after";

export type MyPhoto = { id: string; invoiceId: string; kind: PhotoKind; public: boolean; thumb: string };

const MAX_FULL = 1_600_000;
const MAX_THUMB = 150_000;
const PER_JOB = 12;
const PER_OWNER = 400;

function bytes(v: unknown): Buffer {
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (typeof v === "string" && v.startsWith("\\x")) return Buffer.from(v.slice(2), "hex");
  return Buffer.alloc(0);
}

function decodeJpeg(b64: string, max: number) {
  const buf = Buffer.from(b64, "base64");
  if (buf.length === 0 || buf.length > max) throw new Error("That photo is too big. Try another one.");
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) throw new Error("That file is not a photo Jobbook can use.");
  return buf;
}

export async function myPhotos(userId: string): Promise<MyPhoto[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; invoice_id: string; kind: PhotoKind; public: boolean; thumb: unknown }>`
    select id, invoice_id, kind, public, thumb from jobbook_photos where user_id = ${userId} order by created_at`;
  return rows.map((r) => ({
    id: r.id,
    invoiceId: r.invoice_id,
    kind: r.kind,
    public: r.public,
    thumb: `data:image/jpeg;base64,${bytes(r.thumb).toString("base64")}`,
  }));
}

export async function addPhoto(userId: string, input: { invoiceId: string; kind: PhotoKind; data: string; thumb: string }) {
  const current = await readBook(userId);
  if (!current?.book.invoices.some((i) => i.id === input.invoiceId)) throw new Error("Save the job first, then add photos.");
  const full = decodeJpeg(input.data, MAX_FULL);
  const thumb = decodeJpeg(input.thumb, MAX_THUMB);
  const sql = await getSql();
  const counts = await sql<{ job: number; total: number }>`
    select count(*) filter (where invoice_id = ${input.invoiceId})::int as job, count(*)::int as total
    from jobbook_photos where user_id = ${userId}`;
  if ((counts[0]?.job ?? 0) >= PER_JOB) throw new Error(`A job can have up to ${PER_JOB} photos.`);
  if ((counts[0]?.total ?? 0) >= PER_OWNER) throw new Error(`Your book can hold up to ${PER_OWNER} photos. Remove some old ones first.`);
  // A job's photos share one "show on my page" setting; new ones follow it.
  const prev = await sql<{ public: boolean }>`
    select public from jobbook_photos where user_id = ${userId} and invoice_id = ${input.invoiceId} limit 1`;
  const isPublic = prev[0]?.public ?? true;
  const id = uid();
  await sql`
    insert into jobbook_photos (id, user_id, invoice_id, kind, mime, data, thumb, public)
    values (${id}, ${userId}, ${input.invoiceId}, ${input.kind}, 'image/jpeg', ${full}, ${thumb}, ${isPublic})`;
  return myPhotos(userId);
}

export async function removePhoto(userId: string, id: string) {
  const sql = await getSql();
  await sql`delete from jobbook_photos where user_id = ${userId} and id = ${id}`;
  return myPhotos(userId);
}

export async function setJobPhotosPublic(userId: string, invoiceId: string, isPublic: boolean) {
  const sql = await getSql();
  await sql`update jobbook_photos set public = ${isPublic} where user_id = ${userId} and invoice_id = ${invoiceId}`;
  return myPhotos(userId);
}

/** The full photo, only when its owner chose to show it on the public page. */
export async function publicPhoto(id: string): Promise<Buffer | null> {
  const sql = await getSql();
  const rows = await sql<{ data: unknown; user_id: string }>`
    select data, user_id from jobbook_photos where id = ${id} and public = true`;
  if (!rows[0]) return null;
  if ((await accessFor(rows[0].user_id)).state === "locked") return null;
  return bytes(rows[0].data);
}

// ── Public page ─────────────────────────────────────────────────────────────

function slugify(shop: string) {
  return (
    shop
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "my-company"
  );
}

/** The owner's public page address, made once from the company name and kept after that. */
export async function ensureSlug(userId: string, shop: string): Promise<string> {
  const sql = await getSql();
  const have = await sql<{ slug: string | null }>`select slug from jobbook_books where user_id = ${userId}`;
  if (have[0]?.slug) return have[0].slug;
  const base = slugify(shop);
  for (let n = 0; n < 6; n++) {
    const candidate = n === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const rows = await sql<{ slug: string }>`
        update jobbook_books set slug = ${candidate} where user_id = ${userId} and slug is null returning slug`;
      if (rows[0]) return rows[0].slug;
      const again = await sql<{ slug: string | null }>`select slug from jobbook_books where user_id = ${userId}`;
      if (again[0]?.slug) return again[0].slug;
    } catch {
      // Taken by another business; try a different ending.
    }
  }
  throw new Error("Could not make your page address. Try again.");
}

export function siteUrl(slug: string) {
  return `${appUrl()}/s/${slug}`;
}

export type PublicWork = { invoiceId: string; job: string; month: string; before: string[]; after: string[] };

export type PublicSite = {
  shop: string;
  city: string;
  phone: string;
  line: string;
  services: string[];
  work: PublicWork[];
  reviews: PublicReview[];
  rating: { average: number; count: number } | null;
};

export async function publicSite(slug: string): Promise<PublicSite | null> {
  if (!/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  const sql = await getSql();
  const rows = await sql<{ user_id: string }>`select user_id from jobbook_books where slug = ${slug}`;
  const userId = rows[0]?.user_id;
  if (!userId) return null;
  if ((await accessFor(userId)).state === "locked") return null;
  const current = await readBook(userId);
  if (!current || current.book.sample) return null;
  const { book } = current;
  const photos = await sql<{ id: string; invoice_id: string; kind: PhotoKind }>`
    select id, invoice_id, kind from jobbook_photos
    where user_id = ${userId} and public = true order by created_at`;
  const byJob = new Map<string, PublicWork>();
  for (const p of photos) {
    const inv = book.invoices.find((i) => i.id === p.invoice_id);
    if (!inv) continue;
    const w = byJob.get(inv.id) ?? { invoiceId: inv.id, job: inv.job, month: inv.date.slice(0, 7), before: [], after: [] };
    w[p.kind].push(`/api/photo/${p.id}`);
    byJob.set(inv.id, w);
  }
  const reviewRows = await sql<{ invoice_id: string; stars: number; body: string; name: string; created_at: string | Date }>`
    select invoice_id, stars, body, name, created_at from jobbook_reviews
    where user_id = ${userId} and public = true order by created_at desc limit 50`;
  const reviews: PublicReview[] = reviewRows.map((r) => ({
    stars: r.stars,
    body: r.body,
    name: r.name,
    job: book.invoices.find((i) => i.id === r.invoice_id)?.job ?? "",
    month: new Date(r.created_at).toISOString().slice(0, 7),
  }));
  const rating = reviews.length
    ? { average: Math.round((reviews.reduce((n, r) => n + r.stars, 0) / reviews.length) * 10) / 10, count: reviews.length }
    : null;
  return {
    shop: book.shop,
    city: book.city,
    phone: book.phone,
    line: book.line,
    services: book.services.map((s) => s.trim()).filter(Boolean),
    work: [...byJob.values()].sort((a, b) => b.month.localeCompare(a.month)),
    reviews,
    rating,
  };
}

// ── Reviews ─────────────────────────────────────────────────────────────────

export type PublicReview = { stars: number; body: string; name: string; job: string; month: string };

export type MyReview = { id: string; invoiceId: string; stars: number; body: string; name: string; public: boolean; at: string };

export async function myReviews(userId: string): Promise<MyReview[]> {
  const sql = await getSql();
  const rows = await sql<{ id: string; invoice_id: string; stars: number; body: string; name: string; public: boolean; created_at: string | Date }>`
    select id, invoice_id, stars, body, name, public, created_at from jobbook_reviews
    where user_id = ${userId} order by created_at desc`;
  return rows.map((r) => ({
    id: r.id,
    invoiceId: r.invoice_id,
    stars: r.stars,
    body: r.body,
    name: r.name,
    public: r.public,
    at: new Date(r.created_at).toISOString(),
  }));
}

export async function setReviewPublic(userId: string, id: string, isPublic: boolean) {
  const sql = await getSql();
  await sql`update jobbook_reviews set public = ${isPublic} where user_id = ${userId} and id = ${id}`;
  return myReviews(userId);
}

export function reviewPageUrl(token: string) {
  return `${appUrl()}/r/${token}`;
}

/** The review link for a paid job (the same private token as its pay page). */
export async function reviewLinkFor(userId: string, invoiceId: string) {
  const current = await readBook(userId);
  const inv = current?.book.invoices.find((i) => i.id === invoiceId);
  if (!inv) throw new Error("That job is not in the book anymore.");
  if (!inv.paid) throw new Error("Mark the job paid first, then ask for a review.");
  const token = await ensurePayToken(userId, invoiceId);
  return token ? reviewPageUrl(token) : null;
}

function reviewMail(book: Book, inv: Invoice, link: string) {
  const shop = book.shop || "us";
  const first = inv.customer.split(" ")[0] || inv.customer;
  const text = [
    `Hi ${first},`,
    "",
    `Thanks for choosing ${shop} for ${inv.job}. Would you take 30 seconds to say how it went?`,
    "",
    `Leave a review: ${link}`,
    "",
    `It helps a small business more than you'd think.`,
  ].join("\n");
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;color:#1b1814;line-height:1.5">
    <p>Hi ${esc(first)},</p>
    <p>Thanks for choosing ${esc(shop)} for ${esc(inv.job)}. Would you take 30 seconds to say how it went?</p>
    <p><a href="${esc(link)}" style="display:inline-block;background:#1b1814;color:#f6f1e7;padding:12px 18px;border-radius:8px;text-decoration:none;font-family:Arial,sans-serif">Leave a review</a></p>
    <p style="color:#5c544a">It helps a small business more than you'd think.</p></div>`;
  return { subject: `How did ${shop} do?`, text, html };
}

/** Owner pressed "Email review request". Only to the customer email on that paid job. */
export async function emailReviewRequest(userId: string, invoiceId: string) {
  const link = await reviewLinkFor(userId, invoiceId);
  const current = await readBook(userId);
  if (!current || !link) throw new Error("Couldn't make the review link. Try again.");
  const { book } = current;
  const inv = book.invoices.find((i) => i.id === invoiceId)!;
  const to = (inv.email ?? "").trim();
  if (!isEmail(to)) throw new Error("Add the customer's email to this job first.");
  if (!mailReady()) return { ok: false as const, error: MAIL_NOT_SET_UP, book };
  const last = inv.sends.filter((x) => x.kind === "review" && x.status === "accepted").at(-1);
  if (last && Date.now() - new Date(last.at).getTime() < 60_000) {
    return { ok: false as const, error: "That just went out. Wait a minute before sending it again.", book };
  }
  const r = await sendMail(to, reviewMail(book, inv, link), book, book.ownerEmail);
  const send: Send = {
    id: uid(),
    kind: "review",
    at: new Date().toISOString(),
    to,
    status: r.status,
    ...(r.error ? { error: r.error } : {}),
    ...(r.providerId ? { providerId: r.providerId } : {}),
  };
  const fresh = (await readBook(userId))?.book ?? book;
  fresh.invoices = fresh.invoices.map((i) => (i.id === invoiceId ? { ...i, sends: [...i.sends, send] } : i));
  const { writeBookForServer } = await import("./book.server");
  await writeBookForServer(userId, fresh);
  return r.status === "accepted" ? { ok: true as const, error: null, book: fresh } : { ok: false as const, error: r.error ?? "It did not send.", book: fresh };
}

export type ReviewPage = { shop: string; job: string; firstName: string; paid: boolean; existing: { stars: number; body: string; name: string } | null };

/** What the customer sees on the review page: the company and this one job's title. */
export async function reviewPage(token: string): Promise<ReviewPage | null> {
  const found = await findByToken(token);
  if (!found) return null;
  const sql = await getSql();
  const rows = await sql<{ stars: number; body: string; name: string }>`
    select stars, body, name from jobbook_reviews where user_id = ${found.userId} and invoice_id = ${found.inv.id}`;
  return {
    shop: found.book.shop,
    job: found.inv.job,
    firstName: found.inv.customer.split(" ")[0] || "",
    paid: found.inv.paid,
    existing: rows[0] ?? null,
  };
}

/** The customer leaves (or changes) their review. One per job. */
export async function leaveReview(token: string, input: { stars: number; body: string; name: string }) {
  const found = await findByToken(token);
  if (!found) return { ok: false, message: "This review link is not valid anymore." };
  if (!found.inv.paid) return { ok: false, message: "This job isn't finished in the book yet. Please try again later." };
  const { userId, inv, book } = found;
  const body = input.body.trim().slice(0, 800);
  const name = (input.name.trim() || inv.customer.split(" ")[0] || "Customer").slice(0, 40);
  const sql = await getSql();
  const prior = await sql<{ id: string }>`select id from jobbook_reviews where user_id = ${userId} and invoice_id = ${inv.id}`;
  await sql`
    insert into jobbook_reviews (id, user_id, invoice_id, stars, body, name)
    values (${uid()}, ${userId}, ${inv.id}, ${input.stars}, ${body}, ${name})
    on conflict (user_id, invoice_id) do update
      set stars = excluded.stars, body = excluded.body, name = excluded.name, updated_at = now()`;
  const owner = book.ownerEmail.trim();
  if (!prior[0] && isEmail(owner) && mailReady()) {
    const stars = "★".repeat(input.stars) + "☆".repeat(5 - input.stars);
    const text = `${inv.customer} left a review for ${inv.job}: ${stars}\n\n${body || "(no words, just stars)"}\n\nIt's on your public page now. You can hide it from your book.\n${appUrl()}/book`;
    await sendMail(
      owner,
      {
        subject: `New review from ${inv.customer}: ${input.stars} of 5`,
        text,
        html: `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;padding:24px;line-height:1.5">${text
          .split("\n")
          .map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;"))
          .join("<br>")}</div>`,
      },
      book,
    ).catch(() => undefined);
  }
  return { ok: true, message: `Thank you. Your review is on ${book.shop ? `${book.shop}'s` : "their"} page.` };
}

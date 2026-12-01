/**
 * Server-only: the business's public page and its before/after photos.
 * Photos live in Postgres (resized on the phone first), so no extra storage
 * service is needed. The public page never shows customer names or amounts.
 */
import { getSql } from "./db";
import { accessFor, appUrl, readBook } from "./book.server";
import { uid } from "./jobbook";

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
  return {
    shop: book.shop,
    city: book.city,
    phone: book.phone,
    line: book.line,
    services: book.services.map((s) => s.trim()).filter(Boolean),
    work: [...byJob.values()].sort((a, b) => b.month.localeCompare(a.month)),
  };
}

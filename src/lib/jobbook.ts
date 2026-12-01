export type Direction = "in" | "out";

export type Category = "job" | "materials" | "labor" | "fuel" | "other";

export type FollowKind = "called" | "texted" | "note";

export type FollowUp = {
  id: string;
  date: string;
  kind: FollowKind;
  note: string;
};

export type Entry = {
  id: string;
  date: string;
  who: string;
  what: string;
  amount: number;
  direction: Direction;
  category: Category;
  sourceInvoiceId?: string;
};

export type SendKind = "invoice" | "reminder" | "review";

/** One real attempt to email a customer. Written only by the server. */
export type Send = {
  id: string;
  kind: SendKind;
  /** ISO time the mail provider answered. */
  at: string;
  to: string;
  status: "accepted" | "failed";
  error?: string;
  providerId?: string;
  /** Sent by the automatic chase at this many days past due (7, 14 or 30). */
  auto?: number;
  /** How it went out. Missing means email (older logs). */
  channel?: "email" | "text";
};

export type Invoice = {
  id: string;
  customer: string;
  job: string;
  amount: number;
  date: string;
  paid: boolean;
  paidOn?: string;
  disputed?: boolean;
  phone?: string;
  email?: string;
  /** Unguessable id for the customer's pay page (/pay/<token>). */
  token?: string;
  followUps: FollowUp[];
  sends: Send[];
  /** Customer pressed "I paid" on the pay page. Written only by the server. The owner still confirms. */
  claims: PayClaim[];
};

export type PayMethod = "card" | "venmo" | "zelle";

export type PayClaim = { id: string; at: string; method: PayMethod };

export type Book = {
  shop: string;
  city: string;
  phone: string;
  notifyPhone: string;
  ownerEmail: string;
  /** The address invoices should come from, on the verified sending domain. */
  fromEmail: string;
  /** IANA time zone for the 7 AM note, e.g. America/Los_Angeles. */
  timeZone: string;
  /** The owner's own card payment link (e.g. their Stripe Payment Link). Jobbook never holds money. */
  payCardUrl: string;
  /** Venmo username, without the @. */
  payVenmo: string;
  /** Email or phone the owner receives Zelle at. */
  payZelle: string;
  /** Owner turned on automatic reminders at 7, 14 and 30 days past due. */
  autoChase: boolean;
  line: string;
  services: [string, string, string];
  sample: boolean;
  entries: Entry[];
  invoices: Invoice[];
};

export const LATE_DAYS = 30;

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: "job", label: "Job payment" },
  { id: "materials", label: "Materials" },
  { id: "labor", label: "Labor" },
  { id: "fuel", label: "Fuel & truck" },
  { id: "other", label: "Other" },
];

const KEY = "jobbook-v3";

export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysISO(iso: string, delta: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return todayISO(new Date(y, m - 1, d + delta));
}

export function daysSince(date: string, now = new Date()) {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const start = Date.UTC(y, m - 1, d);
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((end - start) / 86400000));
}

export function invoiceAge(date: string, now = new Date()) {
  const days = daysSince(date, now);
  const late = days >= LATE_DAYS;
  return { days, late, daysUntilLate: late ? 0 : LATE_DAYS - days };
}

export function monthOf(date: string) {
  return date.slice(0, 7);
}

export function currentMonth() {
  return monthOf(todayISO());
}

export function shiftMonth(ym: string, delta: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
}

export function defaultDateFor(ym: string) {
  const today = todayISO();
  return monthOf(today) === ym ? today : `${ym}-01`;
}

export function money(n: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(n);
}

export function uid() {
  return crypto.randomUUID();
}

export function categoryLabel(id: Category) {
  return CATEGORIES.find((c) => c.id === id)?.label ?? "Other";
}

function seed(): Book {
  const ym = currentMonth();
  const day = (n: number) => `${ym}-${String(n).padStart(2, "0")}`;
  const today = todayISO();
  return {
    shop: "North Gate Concrete",
    city: "Harbor City",
    phone: "(310) 555-0148",
    notifyPhone: "",
    ownerEmail: "",
    fromEmail: "",
    timeZone: "",
    payCardUrl: "",
    payVenmo: "",
    payZelle: "",
    autoChase: false,
    line: "Driveways, slabs, and small pads. We show up, pour, and leave it finished.",
    services: ["Driveways and aprons", "Patios and backyard slabs", "Small commercial pads"],
    sample: true,
    entries: [
      {
        id: "s1",
        date: day(3),
        who: "Lopez",
        what: "Harbor Ave remodel",
        amount: 4800,
        direction: "in",
        category: "job",
      },
      {
        id: "s2",
        date: day(8),
        who: "Valley Mix",
        what: "Ready-mix, 6 yards",
        amount: 1260,
        direction: "out",
        category: "materials",
      },
      {
        id: "s3",
        date: day(12),
        who: "Chen",
        what: "Driveway pour",
        amount: 2200,
        direction: "in",
        category: "job",
      },
      {
        id: "s4",
        date: day(14),
        who: "Ramirez",
        what: "Two-day crew",
        amount: 900,
        direction: "out",
        category: "labor",
      },
      {
        id: "s5",
        date: day(18),
        who: "Shell",
        what: "Diesel",
        amount: 186,
        direction: "out",
        category: "fuel",
      },
      {
        id: "s6",
        date: day(21),
        who: "Allied Steel",
        what: "Rebar and wire",
        amount: 640,
        direction: "out",
        category: "materials",
      },
    ],
    invoices: [
      {
        id: "i1",
        customer: "Alvarez",
        job: "Backyard slab",
        amount: 3100,
        date: addDaysISO(today, -45),
        paid: false,
        phone: "(310) 555-0190",
        followUps: [
          {
            id: "f1",
            date: addDaysISO(today, -3),
            kind: "called",
            note: "",
          },
        ],
        sends: [],
        claims: [],
      },
      {
        id: "i2",
        customer: "Kim",
        job: "Garage apron",
        amount: 1750,
        date: addDaysISO(today, -12),
        paid: false,
        phone: "(310) 555-0172",
        followUps: [],
        sends: [],
        claims: [],
      },
    ],
  };
}

export function emptyBook(shop = "My company"): Book {
  return {
    shop,
    city: "",
    phone: "",
    notifyPhone: "",
    ownerEmail: "",
    fromEmail: "",
    timeZone: "",
    payCardUrl: "",
    payVenmo: "",
    payZelle: "",
    autoChase: false,
    line: "",
    services: ["", "", ""],
    sample: false,
    entries: [],
    invoices: [],
  };
}

function normalizeFollowUp(raw: unknown): FollowUp | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Partial<FollowUp>;
  if (f.kind !== "called" && f.kind !== "texted" && f.kind !== "note") return null;
  return {
    id: typeof f.id === "string" ? f.id : uid(),
    date: typeof f.date === "string" ? f.date : todayISO(),
    kind: f.kind,
    note: typeof f.note === "string" ? f.note : "",
  };
}

export function isEmail(s: string | undefined | null) {
  return !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
}

function normalizeSend(raw: unknown): Send | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Partial<Send>;
  if (x.kind !== "invoice" && x.kind !== "reminder" && x.kind !== "review") return null;
  if (x.status !== "accepted" && x.status !== "failed") return null;
  if (typeof x.at !== "string" || typeof x.to !== "string") return null;
  return {
    id: typeof x.id === "string" ? x.id : uid(),
    kind: x.kind,
    at: x.at,
    to: x.to,
    status: x.status,
    error: typeof x.error === "string" ? x.error : undefined,
    providerId: typeof x.providerId === "string" ? x.providerId : undefined,
    ...(typeof x.auto === "number" ? { auto: x.auto } : {}),
    ...(x.channel === "text" || x.channel === "email" ? { channel: x.channel } : {}),
  };
}

function normalizeInvoice(raw: unknown): Invoice | null {
  if (!raw || typeof raw !== "object") return null;
  const i = raw as Partial<Invoice>;
  if (typeof i.customer !== "string" || typeof i.job !== "string") return null;
  const amount = Number(i.amount);
  if (!Number.isFinite(amount)) return null;
  const followUps = Array.isArray(i.followUps)
    ? i.followUps.flatMap((f) => {
        const next = normalizeFollowUp(f);
        return next ? [next] : [];
      })
    : [];
  return {
    id: typeof i.id === "string" ? i.id : uid(),
    customer: i.customer,
    job: i.job,
    amount,
    date: typeof i.date === "string" ? i.date : todayISO(),
    paid: !!i.paid,
    paidOn: typeof i.paidOn === "string" ? i.paidOn : undefined,
    disputed: !!i.disputed,
    phone: typeof i.phone === "string" ? i.phone : "",
    email: typeof i.email === "string" ? i.email : "",
    token: typeof i.token === "string" && /^[A-Za-z0-9-]{20,80}$/.test(i.token) ? i.token : undefined,
    followUps,
    claims: Array.isArray(i.claims)
      ? i.claims.flatMap((c) => {
          const x = c as Partial<PayClaim>;
          if (x.method !== "card" && x.method !== "venmo" && x.method !== "zelle") return [];
          if (typeof x.at !== "string") return [];
          return [{ id: typeof x.id === "string" ? x.id : uid(), at: x.at, method: x.method }];
        })
      : [],
    sends: Array.isArray(i.sends)
      ? i.sends.flatMap((x) => {
          const next = normalizeSend(x);
          return next ? [next] : [];
        })
      : [],
  };
}

export function normalize(data: Partial<Book> | null | undefined): Book | null {
  if (!data || typeof data !== "object") return null;
  if (!Array.isArray(data.entries) || !Array.isArray(data.invoices)) return null;
  const raw = Array.isArray(data.services) ? data.services.filter((s) => typeof s === "string") : [];
  const services: [string, string, string] = [raw[0] ?? "", raw[1] ?? "", raw[2] ?? ""];
  return {
    shop: typeof data.shop === "string" && data.shop.trim() ? data.shop : "My company",
    city: typeof data.city === "string" ? data.city : "",
    phone: typeof data.phone === "string" ? data.phone : "",
    notifyPhone: typeof data.notifyPhone === "string" ? data.notifyPhone : "",
    ownerEmail: typeof data.ownerEmail === "string" ? data.ownerEmail : "",
    fromEmail: typeof data.fromEmail === "string" ? data.fromEmail : "",
    timeZone: typeof data.timeZone === "string" ? data.timeZone : "",
    payCardUrl: typeof data.payCardUrl === "string" ? data.payCardUrl : "",
    payVenmo: typeof data.payVenmo === "string" ? data.payVenmo : "",
    payZelle: typeof data.payZelle === "string" ? data.payZelle : "",
    autoChase: data.autoChase === true,
    line: typeof data.line === "string" ? data.line : "",
    services,
    sample: !!data.sample,
    entries: data.entries,
    invoices: data.invoices.flatMap((rawInvoice) => {
      const next = normalizeInvoice(rawInvoice);
      return next ? [next] : [];
    }),
  };
}

/** The sample book a brand-new account starts with. */
export function sampleBook(): Book {
  return seed();
}

export function loadBook(): Book {
  return seed();
}

export function readSaved(): Book | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return normalize(JSON.parse(raw) as Partial<Book>);
  } catch {
    return null;
  }
}

export function writeSaved(book: Book) {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    /* storage full or blocked — the account copy still saves */
  }
}

export type CustomerGroup = {
  key: string;
  customer: string;
  jobs: Invoice[];
  owed: number;
};

/** Unpaid jobs grouped by customer, in the order the list already sorts them. */
export function owedByCustomer(book: Book, now = new Date()): CustomerGroup[] {
  const groups = new Map<string, CustomerGroup>();
  for (const inv of openInvoices(book, now)) {
    const key = inv.customer.trim().toLowerCase() || inv.id;
    const g = groups.get(key) ?? { key, customer: inv.customer.trim(), jobs: [], owed: 0 };
    g.jobs.push(inv);
    g.owed += inv.amount;
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function lastSend(inv: Invoice, kind?: SendKind) {
  const list = kind ? inv.sends.filter((x) => x.kind === kind) : inv.sends;
  return list[list.length - 1];
}

export function monthEntries(book: Book, ym: string) {
  return book.entries
    .filter((e) => monthOf(e.date) === ym)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export function recentJobs(book: Book) {
  return book.entries
    .filter((e) => e.direction === "in" && e.category === "job")
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 4);
}

export function totals(entries: Entry[]) {
  const cameIn = entries.filter((e) => e.direction === "in").reduce((s, e) => s + e.amount, 0);
  const wentOut = entries.filter((e) => e.direction === "out").reduce((s, e) => s + e.amount, 0);
  return { cameIn, wentOut, left: cameIn - wentOut };
}

export function openInvoices(book: Book, now = new Date()) {
  return book.invoices
    .filter((i) => !i.paid)
    .slice()
    .sort((a, b) => {
      const lateA = invoiceAge(a.date, now).late ? 1 : 0;
      const lateB = invoiceAge(b.date, now).late ? 1 : 0;
      if (lateA !== lateB) return lateB - lateA;
      return daysSince(b.date, now) - daysSince(a.date, now);
    });
}

export function paidInvoices(book: Book) {
  return book.invoices
    .filter((i) => i.paid)
    .slice()
    .sort((a, b) => ((a.paidOn ?? "") < (b.paidOn ?? "") ? 1 : -1));
}

export function followLabel(kind: FollowKind) {
  if (kind === "called") return "Called";
  if (kind === "texted") return "Texted";
  return "Noted";
}

export function noticeText(book: Book, now = new Date()) {
  const open = openInvoices(book, now);
  const late = open.filter((i) => invoiceAge(i.date, now).late);
  const waiting = open.filter((i) => !invoiceAge(i.date, now).late);
  const paid = paidInvoices(book);
  const lines = [`${book.shop || "Jobbook"} — who paid and who didn't`, ""];
  const buckets = aging(book, now).filter((b) => b.count > 0);
  if (buckets.length) {
    lines.push("How late:");
    for (const b of buckets) lines.push(`${b.label}: ${money(b.amount)}`);
    lines.push("");
  }
  lines.push(late.length ? `Late, ${LATE_DAYS} days or more:` : "Late: nobody.");
  for (const i of late) {
    const age = invoiceAge(i.date, now);
    const last = i.followUps[i.followUps.length - 1];
    const tail = last
      ? ` Last: ${followLabel(last.kind).toLowerCase()} ${last.date.slice(5)}.`
      : " No follow-up logged.";
    lines.push(`${i.customer} — ${i.job} — ${money(i.amount)} — ${age.days} days.${tail}`);
  }
  lines.push("");
  lines.push(waiting.length ? "Not late yet:" : "Not late yet: nobody.");
  for (const i of waiting) {
    const age = invoiceAge(i.date, now);
    lines.push(
      `${i.customer} — ${i.job} — ${money(i.amount)} — day ${age.days}. Late in ${age.daysUntilLate} days.`,
    );
  }
  lines.push("");
  lines.push(paid.length ? "Paid:" : "Paid: nobody.");
  for (const i of paid) lines.push(`${i.customer} — ${i.job} — ${money(i.amount)}`);
  lines.push("", "Record only. Jobbook did not collect this money.");
  return lines.join("\n");
}

export function daySpan(date: string, now = new Date()) {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return 0;
  const start = Date.UTC(y, m - 1, d);
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((end - start) / 86400000);
}

export function dueOn(inv: Invoice) {
  return addDaysISO(inv.date, LATE_DAYS);
}

export function dueStatus(inv: Invoice, now = new Date()) {
  const due = dueOn(inv);
  const past = daySpan(due, now);
  return { due, past, overdue: past > 0 };
}

export type AgingBucket = { id: string; label: string; amount: number; count: number };

export function aging(book: Book, now = new Date()): AgingBucket[] {
  const buckets: AgingBucket[] = [
    { id: "current", label: "Not due", amount: 0, count: 0 },
    { id: "d30", label: "1–30 late", amount: 0, count: 0 },
    { id: "d60", label: "31–60 late", amount: 0, count: 0 },
    { id: "d90", label: "61–90 late", amount: 0, count: 0 },
    { id: "d91", label: "Over 90", amount: 0, count: 0 },
  ];
  for (const inv of book.invoices) {
    if (inv.paid) continue;
    const { past } = dueStatus(inv, now);
    const bucket =
      past <= 0 ? buckets[0] : past <= 30 ? buckets[1] : past <= 60 ? buckets[2] : past <= 90 ? buckets[3] : buckets[4];
    bucket.amount += inv.amount;
    bucket.count += 1;
  }
  return buckets;
}

export function spentByCategory(entries: Entry[]) {
  return CATEGORIES.map((c) => ({
    id: c.id,
    label: c.label,
    amount: entries
      .filter((e) => e.direction === "out" && e.category === c.id)
      .reduce((s, e) => s + e.amount, 0),
  })).filter((c) => c.amount > 0);
}

export function invoiceNo(inv: Invoice) {
  const slug = inv.customer.replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase() || "JOB";
  const tag = inv.id.replace(/[^a-z0-9]/gi, "").slice(-3).toUpperCase();
  return `${inv.date.replace(/-/g, "")}-${slug}${tag ? `-${tag}` : ""}`;
}

export function smsHref(phone: string, body: string) {
  const n = phone.replace(/[^\d+]/g, "");
  const q = encodeURIComponent(body);
  return n ? `sms:${n}?&body=${q}` : `sms:?&body=${q}`;
}

export function summaryText(book: Book, ym: string) {
  const rows = monthEntries(book, ym);
  const t = totals(rows);
  const owed = openInvoices(book);
  const lines = [
    `${book.shop || "Untitled"} — ${monthLabel(ym)}`,
    "",
    `Came in: ${money(t.cameIn)}`,
    `Went out: ${money(t.wentOut)}`,
    `Left: ${money(t.left)}`,
    "",
    "Still owed:",
  ];
  if (owed.length === 0) lines.push("Nobody.");
  else {
    owed.forEach((i) => {
      const age = invoiceAge(i.date);
      const late = age.late ? "late" : `day ${age.days}`;
      lines.push(`${i.customer} — ${i.job} — ${money(i.amount)} — ${late}`);
    });
  }
  lines.push("", "This month:");
  if (rows.length === 0) lines.push("Nothing yet.");
  else
    rows
      .slice()
      .reverse()
      .forEach((e) => {
        const sign = e.direction === "in" ? "+" : "−";
        lines.push(`${e.date.slice(5)}  ${sign}${money(e.amount)}  ${e.who} — ${e.what}`);
      });
  return lines.join("\n");
}

export function payMethodLabel(m: PayMethod) {
  return m === "card" ? "card" : m === "venmo" ? "Venmo" : "Zelle";
}

export function venmoHref(handle: string, amount: number, note: string) {
  const h = handle.replace(/^@/, "").trim();
  const q = new URLSearchParams({ txn: "pay", amount: amount.toFixed(2), note });
  return `https://venmo.com/u/${encodeURIComponent(h)}?${q.toString()}`;
}

export function safeHttpUrl(url: string) {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function payMethodsReady(book: Pick<Book, "payCardUrl" | "payVenmo" | "payZelle">) {
  return Boolean(safeHttpUrl(book.payCardUrl) || book.payVenmo.trim() || book.payZelle.trim());
}

/** Days past due when the automatic chase reminds the customer. */
export const CHASE_STEPS = [7, 14, 30] as const;

/**
 * The chase step this job is due for now, or null. Only the latest step reached
 * goes out (a job found 20 days late gets the 14-day note, not 7 and 14 at once),
 * and a step is tried once, whatever the result, so a failure never repeats hourly.
 */
export function nextChase(inv: Invoice, now = new Date()): number | null {
  if (inv.paid || inv.claims.length > 0) return null;
  const due = dueStatus(inv, now);
  if (!due.overdue) return null;
  const tried = inv.sends.map((s) => s.auto ?? 0);
  const highestTried = tried.length ? Math.max(...tried) : 0;
  const reached = CHASE_STEPS.filter((d) => due.past >= d);
  const step = reached.at(-1);
  return step && step > highestTried ? step : null;
}

/** A phone number as +1XXXXXXXXXX for texting, or null if it doesn't look like one. */
export function e164(phone: string | undefined) {
  const raw = (phone ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

// ── Voice entry ──────────────────────────────────────────────────────────────

export type Spoken =
  | { kind: "owed"; customer: string; job: string; amount: number | null }
  | { kind: "in"; who: string; what: string; amount: number | null }
  | { kind: "out"; who: string; what: string; amount: number | null; category: Category };

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function titleCase(s: string) {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function tidy(s: string) {
  return s
    .replace(/\s+/g, " ")
    .replace(/^(?:and|the|a|my|our|for|to|on|from|of|at|with|,|\.)\s+/i, "")
    .replace(/[\s,.]+$/g, "")
    .trim();
}

/** The dollar amount in a spoken sentence, and the sentence with it taken out. */
function spokenAmount(text: string): { amount: number | null; rest: string } {
  let t = text.replace(/\b(\w+)\s+(thousand|grand|hundred)\b/gi, (m, w: string, unit: string) => {
    const n = WORD_NUMBERS[w.toLowerCase()];
    return n ? `${n} ${unit}` : m;
  });
  const re = /\$?\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b|thousand|grand|hundred)?(?:\s*(?:dollars|bucks|usd))?/i;
  const m = re.exec(t);
  if (!m) return { amount: null, rest: text };
  let n = Number(m[1].replace(/,/g, ""));
  const unit = (m[2] ?? "").toLowerCase();
  if (unit === "k" || unit === "thousand" || unit === "grand") n *= 1000;
  if (unit === "hundred") n *= 100;
  t = t.slice(0, m.index) + " " + t.slice(m.index + m[0].length);
  return { amount: Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null, rest: t };
}

/**
 * Turn something said out loud into a draft the owner checks before saving.
 * "Alvarez owes 1200 for the backyard slab" → a job someone owes you.
 * "Kim paid me 800 for the patio" → money in. "Spent 85 on gas" → money out.
 */
export function parseSpoken(said: string): Spoken {
  const raw = said.trim().replace(/^(?:ok(?:ay)?|so|um+|uh+)[,\s]+/i, "").replace(/^(?:log|add|new job|new|put)[:,\s]+/i, "");
  const { amount, rest } = spokenAmount(raw);
  const lower = rest.toLowerCase();

  const outWords = /\b(spent|bought|buy|cost|gas|fuel|diesel|materials?|supplies|lumber|home depot|lowe'?s|paid (?:my|the|our) (?:helper|crew|guy|worker)s?|paid for)\b/;
  const inWords = /\b(paid me|got paid|received|collected|cash from|check from|payment from)\b/;
  const owedWords = /\b(owes?|owing|bill|invoice|charge)\b/;

  if (inWords.test(lower) && !owedWords.test(lower)) {
    let who = "";
    let what = "";
    const a = /^(.*?)\s+paid me\b(.*)$/i.exec(rest);
    const b = /\b(?:from)\s+([a-z' .-]+?)(?:\s+for\s+(.*))?$/i.exec(rest);
    if (a) {
      who = a[1];
      what = a[2].replace(/^\s*(?:for|on)\s+/i, "");
    } else if (b) {
      who = b[1];
      what = b[2] ?? "";
    }
    if (!what) what = /\bfor\s+(.*)$/i.exec(rest)?.[1] ?? "";
    return { kind: "in", who: titleCase(tidy(who.replace(/\b(got paid|received|collected)\b/gi, ""))), what: tidy(what), amount };
  }

  if (outWords.test(lower) && !owedWords.test(lower)) {
    const category: Category = /\b(gas|fuel|diesel|truck)\b/.test(lower)
      ? "fuel"
      : /\b(helper|crew|guy|worker|labor)s?\b/.test(lower)
        ? "labor"
        : /\b(materials?|supplies|lumber|concrete|paint|tile|home depot|lowe'?s|rebar|wood|pipe)\b/.test(lower)
          ? "materials"
          : "other";
    const at = /\b(?:at|from)\s+([a-z' &.-]+?)(?:\s+for\s+.*)?$/i.exec(rest)?.[1] ?? "";
    let what = rest
      .replace(/\b(?:i\s+)?(spent|bought|paid for|paid|cost)\b/gi, " ")
      .replace(/\b(?:at|from)\s+[a-z' &.-]+?(?=\s+for\b|$)/i, " ");
    what = tidy(what.replace(/^\s*(?:on|for)\s+/i, ""));
    return { kind: "out", who: titleCase(tidy(at)), what: what || categoryLabel(category), amount, category };
  }

  // Default: someone owes you for a job.
  let customer = "";
  let job = "";
  const owes = /^(.*?)\s+(?:owes?|owing)(?:\s+me)?\b(.*)$/i.exec(rest);
  const bill = /\b(?:bill|invoice|charge)\s+(.+?)\s+for\s+(.*)$/i.exec(rest);
  if (owes) {
    customer = owes[1];
    job = owes[2].replace(/^\s*(?:me\s+)?(?:for|on)\s+/i, "");
  } else if (bill) {
    customer = bill[1];
    job = bill[2];
  } else {
    const comma = rest.split(/,|\bfor\b/i).map((s) => s.trim()).filter(Boolean);
    customer = comma[0] ?? "";
    job = comma.slice(1).join(" ");
  }
  job = job.replace(/^\s*(?:the|a)\s+/i, "");
  return { kind: "owed", customer: titleCase(tidy(customer)), job: tidy(job), amount };
}

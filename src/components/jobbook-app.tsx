import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Phone,
  Plus,
  Trash2,
} from "lucide-react";
import {
  CATEGORIES,
  type Book,
  type Category,
  type Direction,
  type FollowKind,
  type Invoice,
  categoryLabel,
  currentMonth,
  defaultDateFor,
  dueStatus,
  emptyBook,
  followLabel,
  invoiceNo,
  money,
  monthEntries,
  monthLabel,
  noticeText,
  openInvoices,
  paidInvoices,
  shiftMonth,
  smsHref,
  spentByCategory,
  summaryText,
  todayISO,
  totals,
  aging,
  uid,
} from "@/lib/jobbook";
import { useBook } from "@/lib/use-book";

type Panel = "in" | "out" | "owed" | null;

export function JobbookApp() {
  const { book, touch: save, replace } = useBook();
  const [month, setMonth] = useState(currentMonth);
  const [panel, setPanel] = useState<Panel>(null);
  const [copied, setCopied] = useState(false);
  const [noticeCopied, setNoticeCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [sheetId, setSheetId] = useState<string | null>(null);

  const rows = useMemo(() => monthEntries(book, month), [book, month]);
  const t = useMemo(() => totals(rows), [rows]);
  const owed = useMemo(() => openInvoices(book), [book]);
  const paid = useMemo(() => paidInvoices(book), [book]);
  const callFirst = owed[0];
  const lateCount = owed.filter((i) => dueStatus(i).overdue).length;
  const buckets = useMemo(() => aging(book), [book]);
  const spent = useMemo(() => spentByCategory(rows), [rows]);
  const sheet = book.invoices.find((i) => i.id === sheetId) ?? null;

  function touch(next: Book) {
    save(next);
    setConfirmClear(false);
  }

  function addEntry(input: {
    direction: Direction;
    amount: number;
    who: string;
    what: string;
    category: Category;
    date: string;
  }) {
    touch({
      ...book,
      entries: [{ id: uid(), ...input }, ...book.entries],
    });
    setPanel(null);
  }

  function removeEntry(id: string) {
    touch({ ...book, entries: book.entries.filter((e) => e.id !== id) });
  }

  function addInvoice(input: {
    customer: string;
    job: string;
    amount: number;
    date: string;
    phone: string;
  }) {
    touch({
      ...book,
      invoices: [{ id: uid(), ...input, paid: false, followUps: [] }, ...book.invoices],
    });
    setPanel(null);
  }

  function markPaid(id: string) {
    const inv = book.invoices.find((i) => i.id === id);
    if (!inv || inv.paid) return;
    const date = defaultDateFor(month);
    touch({
      ...book,
      invoices: book.invoices.map((i) =>
        i.id === id ? { ...i, paid: true, paidOn: date, disputed: false } : i,
      ),
      entries: [
        {
          id: uid(),
          date,
          who: inv.customer,
          what: inv.job,
          amount: inv.amount,
          direction: "in",
          category: "job",
          sourceInvoiceId: inv.id,
        },
        ...book.entries,
      ],
    });
  }

  function dispute(id: string) {
    const inv = book.invoices.find((i) => i.id === id);
    if (!inv || !inv.paid) return;
    const date = todayISO();
    touch({
      ...book,
      invoices: book.invoices.map((i) =>
        i.id === id
          ? {
              ...i,
              paid: false,
              paidOn: undefined,
              disputed: true,
              followUps: [
                ...i.followUps,
                { id: uid(), date, kind: "note", note: "Customer disputed the card charge." },
              ],
            }
          : i,
      ),
      entries: [
        {
          id: uid(),
          date,
          who: inv.customer,
          what: `Card dispute — ${inv.job}`,
          amount: inv.amount,
          direction: "out",
          category: "other",
          sourceInvoiceId: inv.id,
        },
        ...book.entries,
      ],
    });
  }

  function logFollowUp(id: string, kind: FollowKind) {
    const date = todayISO();
    touch({
      ...book,
      invoices: book.invoices.map((i) =>
        i.id === id
          ? { ...i, followUps: [...i.followUps, { id: uid(), date, kind, note: "" }] }
          : i,
      ),
    });
  }

  function removeInvoice(id: string) {
    touch({ ...book, invoices: book.invoices.filter((i) => i.id !== id) });
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summaryText(book, month));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  async function copyNotice() {
    try {
      await navigator.clipboard.writeText(noticeText(book));
      setNoticeCopied(true);
      window.setTimeout(() => setNoticeCopied(false), 1600);
    } catch {
      setNoticeCopied(false);
    }
  }

  const firstAge = callFirst ? dueStatus(callFirst) : null;

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-8">
        <header className="flex flex-col gap-2">
          <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">The book</p>
          <input
            aria-label="Company name"
            value={book.shop}
            onChange={(e) => touch({ ...book, shop: e.target.value })}
            className="w-full bg-transparent font-display text-3xl font-semibold tracking-tight text-fg outline-none placeholder:text-muted"
            placeholder="Company name"
          />
          <p className="text-sm leading-relaxed text-muted">
            Money in, money out, and who still owes you. At 30 days a job is late. The notice goes to you, not
            the customer.{" "}
            <Link to="/" className="text-fg underline decoration-border underline-offset-4">
              Back to the site
            </Link>
          </p>
        </header>

        {book.sample ? (
          <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm leading-relaxed text-muted">
            Sample month so you can see the page. Your edits replace it.
          </p>
        ) : null}

        <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-3 py-3">
          <h2 className="font-display text-xl font-semibold tracking-tight">Notice</h2>
          <p className="text-sm leading-relaxed text-muted">
            {lateCount > 0
              ? `${lateCount} late. ${owed.length - lateCount} not late yet. ${paid.length} paid.`
              : owed.length > 0
                ? `Nobody is late. ${owed.length} still owed. ${paid.length} paid.`
                : paid.length > 0
                  ? `Nobody owes you. ${paid.length} paid.`
                  : "Nobody owes you."}{" "}
            This texts you. It does not text the customer.
          </p>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Your number
            <input
              inputMode="tel"
              aria-label="Your number for the notice"
              value={book.notifyPhone}
              placeholder="(310) 555-0148"
              onChange={(e) => touch({ ...book, notifyPhone: e.target.value })}
              className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
            />
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={smsHref(book.notifyPhone, noticeText(book))}
              className="flex h-12 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-fg"
            >
              Text me who paid
            </a>
            <button
              type="button"
              className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-bg text-sm font-medium text-fg"
              onClick={copyNotice}
            >
              {noticeCopied ? <Check className="size-4 text-in" /> : <Copy className="size-4" />}
              {noticeCopied ? "Copied" : "Copy the notice"}
            </button>
          </div>
        </section>

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface text-fg"
            aria-label="Previous month"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
          >
            <span aria-hidden className="font-display text-lg">
              ‹
            </span>
          </button>
          <p className="font-display text-lg font-semibold tracking-tight">{monthLabel(month)}</p>
          <button
            type="button"
            className="flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface text-fg"
            aria-label="Next month"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
          >
            <span aria-hidden className="font-display text-lg">
              ›
            </span>
          </button>
        </div>

        <section className="grid min-w-0 grid-cols-3 gap-2 sm:gap-3">
          <Stat label="Came in" value={money(t.cameIn)} tone="in" />
          <Stat label="Went out" value={money(t.wentOut)} tone="out" />
          <Stat label="Left" value={money(t.left)} tone={t.left < 0 ? "out" : "fg"} />
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight">How late the money is</h2>
            <p className="text-sm text-muted">Due 30 days after the job</p>
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {buckets.map((b) => (
              <li key={b.id} className="min-w-0 rounded-lg border border-border bg-surface px-3 py-3">
                <p className="text-xs text-muted">{b.label}</p>
                <p className={`mt-1 font-display text-sm font-semibold sm:text-lg ${b.id === "current" ? "text-fg" : b.count ? "text-out" : "text-muted"}`}>
                  {money(b.amount)}
                </p>
                <p className="text-xs text-subtle">{b.count === 1 ? "1 job" : `${b.count} jobs`}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
          <section className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-3">
              <h2 className="font-display text-xl font-semibold tracking-tight">Still owed</h2>
              <p className="text-sm text-muted">{money(owed.reduce((s, i) => s + i.amount, 0))}</p>
            </div>

            {callFirst && firstAge ? (
              <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-2 px-3 py-3">
                <Phone className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                <p className="text-sm leading-relaxed text-fg">
                  Call {callFirst.customer} first. {callFirst.job} is {money(callFirst.amount)}.{" "}
                  {firstAge.overdue
                    ? `Past due ${firstAge.past} days.`
                    : firstAge.past === 0
                      ? "Due today."
                      : `Due in ${-firstAge.past} days.`}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted">Nobody owes you right now.</p>
            )}

            <ul className="flex flex-col gap-2">
              {owed.map((inv) => (
                <OwedCard
                  key={inv.id}
                  inv={inv}
                  onPaid={() => markPaid(inv.id)}
                  onFollow={(kind) => logFollowUp(inv.id, kind)}
                  onRemove={() => removeInvoice(inv.id)}
                  onInvoice={() => setSheetId(inv.id)}
                />
              ))}
            </ul>

            {panel === "owed" ? (
              <InvoiceForm date={defaultDateFor(month)} onCancel={() => setPanel(null)} onSave={addInvoice} />
            ) : (
              <button
                type="button"
                className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-surface text-sm font-medium text-fg"
                onClick={() => setPanel("owed")}
              >
                <Plus className="size-4" />
                Add who owes you
              </button>
            )}

            {paid.length > 0 ? (
              <div className="mt-2 flex flex-col gap-2">
                <h3 className="font-display text-lg font-semibold tracking-tight">Paid</h3>
                <ul className="flex flex-col gap-2">
                  {paid.map((inv) => (
                    <li
                      key={inv.id}
                      className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-fg">{inv.customer}</p>
                          <p className="truncate text-sm text-muted">
                            {inv.job}
                            {inv.paidOn ? ` · paid ${inv.paidOn.slice(5)}` : ""}
                          </p>
                        </div>
                        <p className="font-display text-lg font-semibold text-in">{money(inv.amount)}</p>
                      </div>
                      <button
                        type="button"
                        className="h-11 rounded-md border border-border text-sm text-fg"
                        onClick={() => dispute(inv.id)}
                      >
                        Card was disputed
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight">This month</h2>
            {spent.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {spent.map((c) => (
                  <li key={c.id} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted">{c.label}</span>
                    <span className="font-medium text-out">{money(c.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {rows.length === 0 ? (
              <p className="text-sm text-muted">Nothing logged in {monthLabel(month)} yet.</p>
            ) : (
              <ul className="flex flex-col">
                {rows.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 border-b border-border py-3 last:border-b-0">
                    {e.direction === "in" ? (
                      <ArrowDownLeft className="size-4 shrink-0 text-in" aria-hidden />
                    ) : (
                      <ArrowUpRight className="size-4 shrink-0 text-out" aria-hidden />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-fg">{e.who}</p>
                      <p className="truncate text-sm text-muted">
                        {e.date.slice(5)} · {e.what} · {categoryLabel(e.category)}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 font-display text-sm font-semibold sm:text-lg ${e.direction === "in" ? "text-in" : "text-out"}`}
                    >
                      {e.direction === "in" ? "+" : "−"}
                      {money(e.amount)}
                    </p>
                    <button
                      type="button"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted"
                      aria-label={`Delete ${e.what}`}
                      onClick={() => removeEntry(e.id)}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {panel === "in" || panel === "out" ? (
              <EntryForm
                direction={panel}
                date={defaultDateFor(month)}
                onCancel={() => setPanel(null)}
                onSave={addEntry}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="flex h-12 items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-accent-fg"
                  onClick={() => setPanel("in")}
                >
                  <ArrowDownLeft className="size-4" />
                  Money in
                </button>
                <button
                  type="button"
                  className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-surface text-sm font-medium text-fg"
                  onClick={() => setPanel("out")}
                >
                  <ArrowUpRight className="size-4" />
                  Money out
                </button>
              </div>
            )}
          </section>
        </div>

        <div className="flex flex-col gap-2 pt-2 sm:max-w-sm">
          <button
            type="button"
            className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-surface text-sm font-medium text-fg"
            onClick={copySummary}
          >
            {copied ? <Check className="size-4 text-in" /> : <Copy className="size-4" />}
            {copied ? "Copied" : "Copy the one-page summary"}
          </button>
          <button
            type="button"
            className="h-11 text-sm text-muted"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
                return;
              }
              replace(emptyBook(book.shop.trim() || "My company"));
              setPanel(null);
              setConfirmClear(false);
            }}
          >
            {confirmClear ? "Tap again to erase everything" : "Start fresh"}
          </button>
        </div>
      </div>
      {sheet ? <InvoiceSheet book={book} inv={sheet} onClose={() => setSheetId(null)} /> : null}
    </main>
  );
}

function OwedCard({
  inv,
  onPaid,
  onFollow,
  onRemove,
  onInvoice,
}: {
  inv: Invoice;
  onPaid: () => void;
  onFollow: (kind: FollowKind) => void;
  onRemove: () => void;
  onInvoice: () => void;
}) {
  const due = dueStatus(inv);
  const last = inv.followUps.slice(-2);
  const tel = (inv.phone ?? "").replace(/[^\d+]/g, "");
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{inv.customer}</p>
          <p className="truncate text-sm text-muted">{inv.job}</p>
          <p className={`text-sm ${due.overdue ? "text-out" : "text-muted"}`}>
            {inv.disputed ? "Disputed. Unpaid again. " : ""}
            {due.overdue
              ? `Past due ${due.past} days · due ${due.due.slice(5)}`
              : due.past === 0
                ? `Due today · ${due.due.slice(5)}`
                : `Due in ${-due.past} days · ${due.due.slice(5)}`}
          </p>
        </div>
        <p className="font-display text-lg font-semibold text-accent">{money(inv.amount)}</p>
      </div>
      {last.length > 0 ? (
        <ul className="text-sm text-muted">
          {last.map((f) => (
            <li key={f.id}>
              {f.date.slice(5)} · {followLabel(f.kind)}
              {f.note ? ` · ${f.note}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No call or text logged.</p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className="h-11 flex-1 rounded-md bg-accent text-sm font-semibold text-accent-fg"
          onClick={onPaid}
        >
          Mark paid
        </button>
        <button
          type="button"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border text-muted"
          aria-label={`Remove ${inv.customer}`}
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className={`h-11 rounded-md border border-border text-sm text-fg ${tel ? "" : "col-span-2"}`}
          onClick={onInvoice}
        >
          Invoice
        </button>
        {tel ? (
          <a
            href={`tel:${tel}`}
            className="flex h-11 items-center justify-center rounded-md border border-border text-sm text-fg"
          >
            Call
          </a>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className="h-11 rounded-md border border-border text-sm text-fg"
          onClick={() => onFollow("called")}
        >
          Called
        </button>
        <button
          type="button"
          className="h-11 rounded-md border border-border text-sm text-fg"
          onClick={() => onFollow("texted")}
        >
          Texted
        </button>
      </div>
    </li>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "in" | "out" | "fg";
}) {
  const color = tone === "in" ? "text-in" : tone === "out" ? "text-out" : "text-fg";
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface px-2 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 font-display text-sm font-semibold tracking-tight sm:text-2xl ${color}`}>{value}</p>
    </div>
  );
}

function EntryForm({
  direction,
  date,
  onCancel,
  onSave,
}: {
  direction: Direction;
  date: string;
  onCancel: () => void;
  onSave: (input: {
    direction: Direction;
    amount: number;
    who: string;
    what: string;
    category: Category;
    date: string;
  }) => void;
}) {
  const [amount, setAmount] = useState("");
  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const [when, setWhen] = useState(date);
  const [category, setCategory] = useState<Category>(direction === "in" ? "job" : "materials");
  const [error, setError] = useState("");

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(amount);
        if (!who.trim() || !what.trim() || !Number.isFinite(n) || n <= 0) {
          setError("Need a name, what it was, and an amount above zero.");
          return;
        }
        onSave({
          direction,
          amount: Math.round(n * 100) / 100,
          who: who.trim(),
          what: what.trim(),
          category,
          date: when,
        });
      }}
    >
      <p className="font-medium text-fg">{direction === "in" ? "Money in" : "Money out"}</p>
      <Field label="Who" value={who} onChange={setWho} placeholder="Lopez" />
      <Field label="What" value={what} onChange={setWhat} placeholder="Driveway pour" />
      <label className="flex flex-col gap-1 text-sm text-muted">
        Amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Date
        <input
          type="date"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Kind
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        >
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {error ? <p className="text-sm text-out">{error}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="h-11 rounded-md border border-border text-sm text-fg" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="h-11 rounded-md bg-accent text-sm font-semibold text-accent-fg">
          Save
        </button>
      </div>
    </form>
  );
}

function InvoiceForm({
  date,
  onCancel,
  onSave,
}: {
  date: string;
  onCancel: () => void;
  onSave: (input: { customer: string; job: string; amount: number; date: string; phone: string }) => void;
}) {
  const [customer, setCustomer] = useState("");
  const [job, setJob] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [when, setWhen] = useState(date);
  const [error, setError] = useState("");

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(amount);
        if (!customer.trim() || !job.trim() || !Number.isFinite(n) || n <= 0) {
          setError("Need a customer, the job, and an amount above zero.");
          return;
        }
        onSave({
          customer: customer.trim(),
          job: job.trim(),
          amount: Math.round(n * 100) / 100,
          date: when,
          phone: phone.trim(),
        });
      }}
    >
      <p className="font-medium text-fg">Who owes you</p>
      <Field label="Customer" value={customer} onChange={setCustomer} placeholder="Alvarez" />
      <Field label="Phone" value={phone} onChange={setPhone} placeholder="(310) 555-0190" />
      <Field label="Job" value={job} onChange={setJob} placeholder="Backyard slab" />
      <label className="flex flex-col gap-1 text-sm text-muted">
        Amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Date
        <input
          type="date"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        />
      </label>
      {error ? <p className="text-sm text-out">{error}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="h-11 rounded-md border border-border text-sm text-fg" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="h-11 rounded-md bg-accent text-sm font-semibold text-accent-fg">
          Save
        </button>
      </div>
    </form>
  );
}

function InvoiceSheet({ book, inv, onClose }: { book: Book; inv: Invoice; onClose: () => void }) {
  const due = dueStatus(inv);
  return (
    <div className="fixed inset-0 z-30 overflow-y-auto bg-bg/80 px-4 py-8">
      <div className="invoice-sheet mx-auto flex w-full max-w-lg flex-col gap-6 rounded-lg bg-white p-6 text-black shadow-xl">
        <div className="no-print flex justify-end gap-2">
          <button type="button" className="h-11 rounded-md border border-neutral-300 px-4 text-sm" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="h-11 rounded-md bg-neutral-900 px-4 text-sm font-semibold text-white"
            onClick={() => window.print()}
          >
            Print
          </button>
        </div>
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs tracking-widest text-neutral-500 uppercase">Invoice</p>
            <h2 className="font-display text-3xl font-semibold">{book.shop || "Your company"}</h2>
            <p className="text-sm text-neutral-600">{book.city}</p>
            <p className="text-sm text-neutral-600">{book.phone}</p>
          </div>
          <p className="text-right text-sm text-neutral-600">
            {invoiceNo(inv)}
            <br />
            Billed {inv.date}
            <br />
            Due {due.due}
          </p>
        </header>
        <div>
          <p className="text-xs tracking-widest text-neutral-500 uppercase">Bill to</p>
          <p className="text-lg font-medium">{inv.customer}</p>
          {inv.phone ? <p className="text-sm text-neutral-600">{inv.phone}</p> : null}
        </div>
        <div className="border-t border-neutral-200 pt-4">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-lg">{inv.job}</p>
            <p className="font-display text-2xl font-semibold">{money(inv.amount)}</p>
          </div>
          <p className="mt-2 text-sm text-neutral-600">
            {due.overdue ? `Past due ${due.past} days.` : due.past === 0 ? "Due today." : `Due in ${-due.past} days.`}
          </p>
        </div>
        <p className="text-sm leading-relaxed text-neutral-600">
          Pay the company directly. Jobbook does not take the money and does not email this invoice.
        </p>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <input
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
      />
    </label>
  );
}

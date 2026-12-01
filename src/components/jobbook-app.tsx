import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Camera,
  Copy,
  Globe,
  House,
  Settings as SettingsIcon,
  Users,
  Wallet,
  ExternalLink,
  Link2,
  Mail,
  MessageSquare,
  Mic,
  Pencil,
  Phone,
  Plus,
  Trash2,
} from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import type { Access } from "@/lib/book.server";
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
  invoiceAge,
  invoiceNo,
  isEmail,
  money,
  owedByCustomer,
  parseSpoken,
  payMethodLabel,
  payMethodsReady,
  safeHttpUrl,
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
import { usePhotos, useReviews } from "@/lib/use-photos";
import type { MyPhoto, PhotoKind } from "@/lib/site.server";

type Panel = "in" | "out" | "owed" | null;

type SendFn = (invoiceId: string, kind: "invoice" | "reminder") => Promise<{ ok: boolean; error: string | null }>;

export function JobbookApp() {
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const signedOut = !isPending && (!user || user.isDevFallback);

  useEffect(() => {
    if (signedOut) void navigate({ to: "/login" });
  }, [signedOut, navigate]);

  if (isPending || !user || user.isDevFallback) {
    return (
      <main className="min-h-dvh bg-bg text-fg">
        <p className="mx-auto max-w-5xl px-4 pt-10 text-sm text-muted sm:px-8">
          {isPending ? "Opening your book." : "Sign in to open your book."}
        </p>
      </main>
    );
  }
  return <TheBook userId={user.id} signInEmail={user.primaryEmail ?? ""} />;
}

function whenText(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const SYNC_TEXT = {
  local: "Saved on this phone only.",
  loading: "Opening your book.",
  saved: "Saved to your account.",
  saving: "Saving.",
  offline: "Not saved to your account yet. Check the connection.",
} as const;

type Tab = "home" | "owed" | "money" | "page" | "settings";

const TABS: { id: Tab; label: string; Icon: typeof House }[] = [
  { id: "home", label: "Home", Icon: House },
  { id: "owed", label: "Owed", Icon: Users },
  { id: "money", label: "Money", Icon: Wallet },
  { id: "page", label: "My page", Icon: Globe },
  { id: "settings", label: "Settings", Icon: SettingsIcon },
];

function TabBar({ tab, onGo, owedCount }: { tab: Tab; onGo: (t: Tab) => void; owedCount: number }) {
  return (
    <nav
      aria-label="Book pages"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <ul className="mx-auto grid max-w-3xl grid-cols-5">
        {TABS.map(({ id, label, Icon }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => onGo(id)}
              className={`relative flex h-16 w-full flex-col items-center justify-center gap-1 text-xs ${
                tab === id ? "font-semibold text-accent" : "text-muted"
              }`}
            >
              <Icon className="size-5" aria-hidden />
              {label}
              {id === "owed" && owedCount > 0 ? (
                <span className="absolute top-2 left-1/2 ml-2 rounded-full bg-accent px-1.5 text-[10px] leading-4 font-semibold text-accent-fg">
                  {owedCount}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function PageTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm leading-relaxed text-muted">{sub}</p>
    </header>
  );
}

function HomeOwedCard({ owed, lateCount, onOpen }: { owed: Invoice[]; lateCount: number; onOpen: () => void }) {
  const total = owed.reduce((s, i) => s + i.amount, 0);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-4 text-left"
    >
      <div>
        <p className="text-sm text-muted">Still owed to you</p>
        <p className="font-display text-2xl font-semibold text-accent">{money(total)}</p>
        <p className={`text-sm ${lateCount ? "text-out" : "text-muted"}`}>
          {owed.length === 0
            ? "Nobody owes you right now."
            : `${owed.length} ${owed.length === 1 ? "job" : "jobs"}${lateCount ? ` · ${lateCount} late` : ""}`}
        </p>
      </div>
      <span className="text-sm font-medium text-fg">See who ›</span>
    </button>
  );
}

function TheBook({ userId, signInEmail }: { userId: string; signInEmail: string }) {
  const {
    book,
    ready,
    sync,
    mailReady,
    textReady,
    siteUrl,
    notes,
    from,
    access,
    stripeReady,
    imported,
    touch: save,
    replace,
    sendToCustomer,
    sendOwnerList,
    payLink,
    saveNow,
  } = useBook(userId);
  const pics = usePhotos(userId, saveNow);
  const asks = useReviews(userId, saveNow);
  const [siteCopied, setSiteCopied] = useState(false);
  const [tab, setTab] = useState<Tab>("home");
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.replace("#", "");
      setTab(TABS.some((t) => t.id === h) ? (h as Tab) : "home");
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  function go(next: Tab) {
    setTab(next);
    if (window.location.hash !== `#${next}`) window.history.pushState(null, "", `#${next}`);
    window.scrollTo({ top: 0 });
  }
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
  const groups = useMemo(() => owedByCustomer(book), [book]);
  const lateList = owed.filter((i) => invoiceAge(i.date).late);
  const waitingList = owed.filter((i) => !invoiceAge(i.date).late);
  const [editId, setEditId] = useState<string | null>(null);
  const [lookAround, setLookAround] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [listMsg, setListMsg] = useState("");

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
    email: string;
  }) {
    touch({
      ...book,
      invoices: [{ id: uid(), ...input, paid: false, followUps: [], sends: [], claims: [] }, ...book.invoices],
    });
    setPanel(null);
  }

  function editInvoice(
    id: string,
    input: { job: string; amount: number; date: string; phone: string; email: string },
  ) {
    touch({
      ...book,
      invoices: book.invoices.map((i) => (i.id === id && !i.paid ? { ...i, ...input } : i)),
    });
    setEditId(null);
  }

  async function emailList() {
    setListBusy(true);
    setListMsg("");
    try {
      const r = await sendOwnerList();
      setListMsg(r.sent ? "Sent to you." : (r.reason ?? "It did not send."));
    } catch {
      setListMsg("Could not reach the server. Nothing was sent.");
    } finally {
      setListBusy(false);
    }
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

  function logFollowUp(id: string, kind: FollowKind, note = "") {
    const date = todayISO();
    touch({
      ...book,
      invoices: book.invoices.map((i) =>
        i.id === id
          ? { ...i, followUps: [...i.followUps, { id: uid(), date, kind, note }] }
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

  if (ready && sync !== "loading" && book.sample && !lookAround && access?.state !== "locked") {
    return (
      <SetupCompany
        onLookAround={() => setLookAround(true)}
        onSave={(input) =>
          replace({
            ...emptyBook(input.shop),
            ...input,
            ownerEmail: book.ownerEmail || signInEmail,
            timeZone: book.timeZone,
            sample: false,
          })
        }
      />
    );
  }

  if (access?.state === "locked") {
    return (
      <main className="min-h-dvh bg-bg text-fg">
        <div className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 pt-10 pb-16">
          <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">The book</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Your book is closed for now</h1>
          <p className="text-sm leading-relaxed text-muted">
            The free stretch ended {dayText(access.trialEndsAt)}. Everything you saved is kept. Start the $29 a month
            plan and the book opens again, with everything included.
          </p>
          <PlanButton access={access} stripeReady={stripeReady} />
          <button
            type="button"
            className="h-11 text-sm text-muted"
            onClick={() => void signOut("/login").catch(() => undefined)}
          >
            Sign out{signInEmail ? ` (${signInEmail})` : ""}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 pb-28 sm:px-8">
        {tab === "home" ? (
          <>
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
                  <Link to="/" className="text-fg underline decoration-border underline-offset-4">
                    Back to the site
                  </Link>
                </p>
              <p className="text-xs text-subtle" aria-live="polite">
                {ready ? SYNC_TEXT[sync] : SYNC_TEXT.loading}
                {imported ? " The book saved on this phone is now on your account." : ""}
              </p>
            </header>
            <PlanCard access={access} stripeReady={stripeReady} />
            <VoiceLog
              onOwed={(x) => addInvoice({ ...x, date: todayISO(), phone: "", email: "" })}
              onEntry={(x) => addEntry({ ...x, date: todayISO() })}
            />
            {book.sample ? (
              <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm leading-relaxed text-muted">
                Sample month so you can see the page. Your edits replace it.
              </p>
            ) : null}
            <HomeOwedCard owed={owed} lateCount={lateCount} onOpen={() => go("owed")} />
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
          </>
        ) : null}

        {tab === "owed" ? (
          <>
            <PageTitle title="Who owes you" sub="Text the invoice, send reminders, add photos, and ask for reviews when it's paid." />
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

              <ul className="flex flex-col gap-3">
                {groups.map((g) => (
                  <li key={g.key} className="flex flex-col gap-2">
                    {g.jobs.length > 1 ? (
                      <div className="flex items-baseline justify-between gap-3 px-1">
                        <p className="font-display text-lg font-semibold tracking-tight">
                          {g.customer} <span className="text-sm font-normal text-muted">· {g.jobs.length} jobs</span>
                        </p>
                        <p className="text-sm text-muted">
                          Owes <span className="font-semibold text-accent">{money(g.owed)}</span>
                        </p>
                      </div>
                    ) : null}
                    <ul className="flex flex-col gap-2">
                      {g.jobs.map((inv) =>
                        editId === inv.id ? (
                          <li key={inv.id}>
                            <EditJobForm
                              inv={inv}
                              onCancel={() => setEditId(null)}
                              onSave={(input) => editInvoice(inv.id, input)}
                            />
                          </li>
                        ) : (
                          <OwedCard
                            key={inv.id}
                            inv={inv}
                            mailReady={mailReady}
                            onPaid={() => markPaid(inv.id)}
                            onFollow={(kind) => logFollowUp(inv.id, kind)}
                            onRemove={() => removeInvoice(inv.id)}
                            onInvoice={() => setSheetId(inv.id)}
                            onEdit={() => setEditId(inv.id)}
                            onSend={sendToCustomer}
                            shop={book.shop}
                            payLink={payLink}
                            onTexted={() => logFollowUp(inv.id, "texted", "Opened a text with the pay link")}
                          >
                            <JobPhotos inv={inv} pics={pics} />
                          </OwedCard>
                        ),
                      )}
                    </ul>
                  </li>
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
                        <ReviewAsk inv={inv} shop={book.shop} asks={asks} mailReady={mailReady} />
                        <JobPhotos inv={inv} pics={pics} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {tab === "money" ? (
          <>
            <PageTitle title="Money in and out" sub="What came in and what went out, month by month." />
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
          </>
        ) : null}

        {tab === "page" ? (
          <>
            <PageTitle title="My page" sub="What customers see when you send them your link." />
            <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3">
              <h2 className="font-display text-xl font-semibold tracking-tight">Your public page</h2>
              {siteUrl ? (
                <>
                  <p className="text-sm leading-relaxed text-muted">
                    Send this to anyone looking for a quote. It shows your company, what you do, and the before and after
                    photos you add to jobs. It never shows customer names or amounts.
                  </p>
                  <p className="break-all text-sm text-fg">{`${typeof window === "undefined" ? "" : window.location.origin}${siteUrl}`}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={siteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg"
                    >
                      <ExternalLink className="size-4" />
                      Open it
                    </a>
                    <button
                      type="button"
                      className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(`${window.location.origin}${siteUrl}`);
                          setSiteCopied(true);
                          window.setTimeout(() => setSiteCopied(false), 2000);
                        } catch {
                          /* the address is shown above to copy by hand */
                        }
                      }}
                    >
                      {siteCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
                      {siteCopied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted">Your page address is being made. It shows here in a moment.</p>
              )}
            </section>
            <ReviewsList asks={asks} book={book} />
          </>
        ) : null}

        {tab === "settings" ? (
          <>
            <PageTitle title="Settings" sub="Your company, how you get paid, and reminders." />
            <PlanCard access={access} stripeReady={stripeReady} />
            <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-3 py-3">
              <h2 className="font-display text-xl font-semibold tracking-tight">Your company on invoices</h2>
              <Field
                label="Company name"
                value={book.shop}
                onChange={(v) => touch({ ...book, shop: v })}
                placeholder="North Gate Concrete"
              />
              <Field
                label="Invoices come from (email)"
                value={book.fromEmail}
                onChange={(v) => touch({ ...book, fromEmail: v })}
                placeholder="billing@yourcompany.com"
                type="email"
              />
              <p className={`text-sm leading-relaxed ${from?.mode === "own" ? "text-muted" : "text-out"}`}>
                {from ? from.note : "Checking how email is set up."}
              </p>
              <h3 className="mt-2 font-display text-lg font-semibold tracking-tight">How customers pay you</h3>
              <p className="text-sm leading-relaxed text-muted">
                Each invoice gets its own page with these buttons. The money goes straight to you. Jobbook never holds it.
              </p>
              <Field
                label="Your card payment link (Square, Stripe, PayPal)"
                value={book.payCardUrl}
                onChange={(v) => touch({ ...book, payCardUrl: v })}
                placeholder="https://square.link/u/..."
                type="url"
              />
              {book.payCardUrl.trim() && !safeHttpUrl(book.payCardUrl) ? (
                <p className="text-sm text-out">That link needs to start with https://</p>
              ) : null}
              <Field
                label="Venmo username"
                value={book.payVenmo}
                onChange={(v) => touch({ ...book, payVenmo: v })}
                placeholder="@northgate-concrete"
              />
              <Field
                label="Zelle email or phone"
                value={book.payZelle}
                onChange={(v) => touch({ ...book, payZelle: v })}
                placeholder="billing@yourcompany.com"
              />
              {!payMethodsReady(book) ? (
                <p className="text-sm text-out">Add at least one way to pay, or the invoice page will only show the amount and your phone.</p>
              ) : null}
            </section>
            <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight">Chase late customers for me</h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted">
                    At 7, 14 and 30 days past due, Jobbook sends the customer one short reminder with their pay link.
                    Only between 9 AM and 6 PM ({tzLabel(book.timeZone)}). It stops when you mark the job paid or the
                    customer says they paid.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={book.autoChase}
                  aria-label="Chase late customers for me"
                  onClick={() => touch({ ...book, autoChase: !book.autoChase })}
                  className={`relative mt-1 h-7 w-12 shrink-0 rounded-full border transition-colors ${
                    book.autoChase ? "border-accent bg-accent" : "border-border bg-bg"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 size-5 rounded-full transition-all ${
                      book.autoChase ? "left-6 bg-accent-fg" : "left-0.5 bg-muted"
                    }`}
                  />
                </button>
              </div>
              <p className="text-sm leading-relaxed text-muted">
                {book.autoChase ? "On. " : "Off. "}
                By email when the job has the customer's email
                {mailReady === false ? " (email is not set up on this server yet, so none will go out)" : ""}.{" "}
                {textReady
                  ? "By text when the job has a phone number."
                  : "Texting is not set up on this server yet, so reminders go by email only."}{" "}
                Each try shows on the job, sent or not.
              </p>
            </section>
            <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-3 py-3">
              <h2 className="font-display text-xl font-semibold tracking-tight">Who paid and who didn't</h2>
              <p className="text-sm leading-relaxed text-muted">
                {lateCount > 0
                  ? `${lateList.length} late. ${waitingList.length} not late yet. ${paid.length} paid.`
                  : owed.length > 0
                    ? `Nobody is late. ${owed.length} still owed. ${paid.length} paid.`
                    : paid.length > 0
                      ? `Nobody owes you. ${paid.length} paid.`
                      : "Nobody owes you."}{" "}
                This list is for you. It never goes to a customer.
              </p>
              <NoticeList title={`Late, 30 days or more`} items={lateList} tail={(i) => `${invoiceAge(i.date).days} days`} late />
              <NoticeList title="Not late yet" items={waitingList} tail={(i) => `late in ${invoiceAge(i.date).daysUntilLate} days`} />
              <NoticeList title="Paid" items={paid} tail={(i) => (i.paidOn ? `paid ${i.paidOn.slice(5)}` : "")} />

              <label className="flex flex-col gap-1 text-sm text-muted">
                Your email, for this list
                <input
                  type="email"
                  inputMode="email"
                  aria-label="Your email for the list"
                  value={book.ownerEmail}
                  placeholder={signInEmail || "you@example.com"}
                  onChange={(e) => touch({ ...book, ownerEmail: e.target.value })}
                  className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
                />
              </label>
              <p className="text-sm leading-relaxed text-muted">
                {mailReady === false
                  ? "Email is not set up on this server yet, so no list or invoice can go out."
                  : isEmail(book.ownerEmail)
                    ? `Every day at 7 AM (${tzLabel(book.timeZone)}) this list is emailed to you: who paid since the last note and who is still late. It goes out only if something is unpaid or someone paid.`
                    : "Save your email and this list is emailed to you every day at 7 AM, when something is unpaid or someone paid."}
              </p>
              <label className="flex flex-col gap-1 text-sm text-muted">
                Your time zone, for the 7 AM email
                <select
                  value={book.timeZone || ""}
                  onChange={(e) => touch({ ...book, timeZone: e.target.value })}
                  className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
                >
                  {zoneOptions(book.timeZone).map((z) => (
                    <option key={z} value={z}>
                      {tzLabel(z)}
                    </option>
                  ))}
                </select>
              </label>
              {notes.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-fg">Notes sent to you</p>
                  <ul className="flex flex-col gap-0.5 text-sm">
                    {notes.map((n) => (
                      <li key={n.at + n.kind} className={n.status === "failed" ? "text-out" : "text-muted"}>
                        {whenText(n.at)} · {n.kind === "morning" ? "7 AM note" : "You asked"} ·{" "}
                        {n.status === "accepted"
                          ? `to ${n.to}, Resend accepted it`
                          : n.status === "skipped"
                            ? "not sent, nothing unpaid and nobody paid"
                            : `did not send. ${n.error ?? ""}`}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <button
                type="button"
                disabled={listBusy || !isEmail(book.ownerEmail)}
                className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border bg-bg text-sm font-medium text-fg disabled:opacity-50"
                onClick={emailList}
              >
                <Mail className="size-4" />
                {listBusy ? "Sending" : "Email me this list now"}
              </button>
              {listMsg ? (
                <p className={`text-sm ${listMsg === "Sent to you." ? "text-in" : "text-out"}`} aria-live="polite">
                  {listMsg}
                </p>
              ) : null}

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
            <div className="flex flex-col gap-2 pt-2 sm:max-w-sm">
              <button
                type="button"
                className="h-11 text-sm text-muted"
                onClick={() => {
                  void signOut("/login").catch(() => undefined);
                }}
              >
                Sign out{signInEmail ? ` (${signInEmail})` : ""}
              </button>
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
                  replace({
                    ...emptyBook(book.shop.trim() || "My company"),
                    ownerEmail: book.ownerEmail,
                    notifyPhone: book.notifyPhone,
                  });
                  setPanel(null);
                  setConfirmClear(false);
                }}
              >
                {confirmClear ? "Tap again to erase everything" : "Start fresh"}
              </button>
            </div>
          </>
        ) : null}
      </div>
      <TabBar tab={tab} onGo={go} owedCount={owed.length} />
      {sheet ? (
        <InvoiceSheet
          book={book}
          inv={sheet}
          mailReady={mailReady}
          onSend={sendToCustomer}
          onClose={() => setSheetId(null)}
        />
      ) : null}
    </main>
  );
}

const TRADES: { id: string; label: string; services: [string, string, string]; line: string }[] = [
  { id: "concrete", label: "Concrete", services: ["Driveways and aprons", "Patios and slabs", "Repairs and resurfacing"], line: "Driveways, patios, and slabs, poured right and left clean." },
  { id: "painting", label: "Painting", services: ["Interior painting", "Exterior painting", "Cabinets and trim"], line: "Clean lines, careful prep, and a house that looks new." },
  { id: "landscaping", label: "Landscaping", services: ["Weekly yard care", "Planting and cleanups", "Irrigation repair"], line: "Yards kept sharp, week after week." },
  { id: "appraisal", label: "Appraisal", services: ["Home appraisals", "Refinance appraisals", "Estate and divorce appraisals"], line: "Fair, on-time appraisals you can stand behind." },
  { id: "plumbing", label: "Plumbing", services: ["Leaks and repairs", "Water heaters", "Drains and sewer lines"], line: "Fast, honest plumbing. We fix it right the first time." },
  { id: "electrical", label: "Electrical", services: ["Panels and wiring", "Lighting and fixtures", "Outlets and repairs"], line: "Licensed electrical work, done safe and done on time." },
  { id: "roofing", label: "Roofing", services: ["Roof repair", "Roof replacement", "Gutters"], line: "Roofs that keep the rain out, repaired or replaced." },
  { id: "hvac", label: "Heating and air", services: ["AC repair", "Furnace service", "New installs"], line: "Heating and cooling that works when you need it." },
  { id: "cleaning", label: "Cleaning", services: ["Home cleaning", "Move-out cleaning", "Office cleaning"], line: "Spotless homes and offices, on your schedule." },
  { id: "handyman", label: "Handyman", services: ["Repairs", "Installs and assembly", "Small remodels"], line: "The small jobs nobody else wants, done well." },
  { id: "other", label: "Something else", services: ["", "", ""], line: "" },
];

function SetupCompany({
  onSave,
  onLookAround,
}: {
  onSave: (input: { shop: string; city: string; phone: string; line: string; services: [string, string, string] }) => void;
  onLookAround: () => void;
}) {
  const [shop, setShop] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [trade, setTrade] = useState("");
  const [services, setServices] = useState<[string, string, string]>(["", "", ""]);
  const [line, setLine] = useState("");
  const [error, setError] = useState("");

  function pickTrade(id: string) {
    setTrade(id);
    const t = TRADES.find((x) => x.id === id);
    if (!t) return;
    setServices([...t.services] as [string, string, string]);
    if (!line.trim() || TRADES.some((x) => x.line === line)) setLine(t.line);
  }

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <form
        className="mx-auto flex w-full max-w-lg flex-col gap-4 px-4 pt-10 pb-16"
        onSubmit={(e) => {
          e.preventDefault();
          if (!shop.trim()) {
            setError("Need your company name.");
            return;
          }
          onSave({
            shop: shop.trim(),
            city: city.trim(),
            phone: phone.trim(),
            line: line.trim(),
            services: services.map((x) => x.trim()) as [string, string, string],
          });
        }}
      >
        <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">Set up</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Your company</h1>
        <p className="text-sm leading-relaxed text-muted">
          This goes on your site and on every invoice. You can change any of it later.
        </p>
        <Field label="Company name" value={shop} onChange={setShop} placeholder="Lopez Painting" />
        <Field label="City" value={city} onChange={setCity} placeholder="Torrance" />
        <Field label="Phone" value={phone} onChange={setPhone} placeholder="(310) 555-0148" />
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">What kind of work</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {TRADES.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={trade === t.id}
                onClick={() => pickTrade(t.id)}
                className={`h-11 rounded-md border px-2 text-sm ${trade === t.id ? "border-accent bg-accent text-accent-fg font-semibold" : "border-border bg-surface text-fg"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        {trade ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted">Three things you do</p>
            {services.map((sv, i) => (
              <input
                key={i}
                aria-label={`Service ${i + 1}`}
                value={sv}
                placeholder={`Service ${i + 1}`}
                onChange={(e) => {
                  const next = [...services] as [string, string, string];
                  next[i] = e.target.value;
                  setServices(next);
                }}
                className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
              />
            ))}
          </div>
        ) : null}
        <Field label="What you do, in one sentence" value={line} onChange={setLine} placeholder="Clean lines, careful prep." />
        {error ? <p className="text-sm text-out">{error}</p> : null}
        <button type="submit" className="h-12 rounded-lg bg-accent text-sm font-semibold text-accent-fg">
          Make my book
        </button>
        <button type="button" className="h-11 text-sm text-muted" onClick={onLookAround}>
          Look around the sample first
        </button>
      </form>
    </main>
  );
}

function dayText(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "long", day: "numeric" });
}

const COMMON_ZONES = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Phoenix",
  "America/Chicago",
  "America/New_York",
  "America/Anchorage",
  "Pacific/Honolulu",
];

function zoneOptions(current: string) {
  const here = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "";
  return [...new Set([current, here, ...COMMON_ZONES].filter(Boolean))];
}

function tzLabel(tz: string) {
  if (!tz) return "Pacific time";
  const names: Record<string, string> = {
    "America/Los_Angeles": "Pacific time",
    "America/Denver": "Mountain time",
    "America/Phoenix": "Arizona time",
    "America/Chicago": "Central time",
    "America/New_York": "Eastern time",
    "America/Anchorage": "Alaska time",
    "Pacific/Honolulu": "Hawaii time",
  };
  return names[tz] ?? tz.replace(/_/g, " ");
}

function PlanButton({ access, stripeReady }: { access: Access | null; stripeReady: boolean | null }) {
  if (!access) return null;
  if (!stripeReady || !access.payUrl) {
    return <p className="text-sm text-out">Payments are not set up on this server yet, so the plan can't be started.</p>;
  }
  return (
    <a
      href={access.payUrl}
      className="flex h-12 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-fg"
    >
      Start the $29 a month plan
    </a>
  );
}

function PlanCard({ access, stripeReady }: { access: Access | null; stripeReady: boolean | null }) {
  if (!access) return null;
  if (access.state === "active") {
    return (
      <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-muted">
        Plan: $29 a month, active. Everything is included.
      </p>
    );
  }
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3">
      <p className="text-sm leading-relaxed text-muted">
        Free until {dayText(access.trialEndsAt)}. After that the book stays open with the $29 a month plan. Everything
        is included.
        {access.status && access.status !== "active" ? ` Last payment status: ${access.status.replace(/_/g, " ")}.` : ""}
      </p>
      <PlanButton access={access} stripeReady={stripeReady} />
    </section>
  );
}

function NoticeList({
  title,
  items,
  tail,
  late,
}: {
  title: string;
  items: Invoice[];
  tail: (i: Invoice) => string;
  late?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className={`text-sm font-medium ${late && items.length ? "text-out" : "text-fg"}`}>{title}</p>
      {items.length === 0 ? (
        <p className="text-sm text-subtle">Nobody.</p>
      ) : (
        <ul className="flex flex-col gap-0.5 text-sm text-muted">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {i.customer} · {i.job}
              </span>
              <span className="shrink-0">
                {money(i.amount)}
                {tail(i) ? ` · ${tail(i)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function sendLine(inv: Invoice, kind: "invoice" | "reminder", channel: "email" | "text" = "email") {
  const last = inv.sends.filter((x) => x.kind === kind && (x.channel ?? "email") === channel).at(-1);
  if (!last) return null;
  const texted = last.channel === "text";
  const name = kind === "invoice" ? "Invoice" : last.auto ? `${last.auto}-day automatic reminder` : "Reminder";
  const what = `${name} ${texted ? "texted" : "emailed"}`;
  const provider = texted ? "Twilio" : "Resend";
  return last.status === "accepted"
    ? { ok: true, text: `${what} ${whenText(last.at)} to ${last.to}. ${provider} accepted it.` }
    : { ok: false, text: `${name} did not send (${whenText(last.at)}). ${last.error ?? ""}` };
}

function SendButtons({
  inv,
  mailReady,
  onSend,
  tone = "dark",
}: {
  inv: Invoice;
  mailReady: boolean | null;
  onSend: SendFn;
  tone?: "dark" | "paper";
}) {
  const [busy, setBusy] = useState<"invoice" | "reminder" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const hasEmail = isEmail(inv.email);
  const btn =
    tone === "paper"
      ? "h-11 rounded-md border border-neutral-300 px-3 text-sm disabled:opacity-50"
      : "flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg disabled:opacity-50";
  const muted = tone === "paper" ? "text-neutral-600" : "text-muted";
  const bad = tone === "paper" ? "text-red-700" : "text-out";
  const good = tone === "paper" ? "text-green-800" : "text-in";

  async function go(kind: "invoice" | "reminder") {
    setBusy(kind);
    setMsg(null);
    try {
      const r = await onSend(inv.id, kind);
      setMsg(
        r.ok
          ? { ok: true, text: kind === "invoice" ? "Invoice sent. Resend accepted it." : "Reminder sent. Resend accepted it." }
          : { ok: false, text: r.error ?? "It did not send." },
      );
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error && err.message ? err.message : "Could not reach the server. Nothing was sent." });
    } finally {
      setBusy(null);
    }
  }

  const lines = [sendLine(inv, "invoice"), sendLine(inv, "reminder"), sendLine(inv, "reminder", "text")].filter(Boolean) as { ok: boolean; text: string }[];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={btn} disabled={!hasEmail || busy !== null} onClick={() => go("invoice")}>
          {busy === "invoice" ? "Sending" : "Email invoice"}
        </button>
        <button type="button" className={btn} disabled={!hasEmail || busy !== null} onClick={() => go("reminder")}>
          {busy === "reminder" ? "Sending" : "Send reminder"}
        </button>
      </div>
      {!hasEmail ? (
        <p className={`text-sm ${muted}`}>No customer email on this job. Edit the job to add one, then you can email it.</p>
      ) : mailReady === false ? (
        <p className={`text-sm ${muted}`}>Email is not set up on this server yet, so pressing these will not send anything.</p>
      ) : null}
      {msg ? (
        <p className={`text-sm ${msg.ok ? good : bad}`} aria-live="polite">
          {msg.text}
        </p>
      ) : null}
      {lines.map((l) => (
        <p key={l.text} className={`text-sm ${l.ok ? muted : bad}`}>
          {l.text}
        </p>
      ))}
    </div>
  );
}

function OwedCard({
  inv,
  mailReady,
  onPaid,
  onFollow,
  onRemove,
  onInvoice,
  onEdit,
  onSend,
  shop,
  payLink,
  onTexted,
  children,
}: {
  inv: Invoice;
  mailReady: boolean | null;
  onPaid: () => void;
  onFollow: (kind: FollowKind) => void;
  onRemove: () => void;
  onInvoice: () => void;
  onEdit: () => void;
  onSend: SendFn;
  shop: string;
  payLink: (invoiceId: string) => Promise<string | null>;
  onTexted: () => void;
  children?: ReactNode;
}) {
  const due = dueStatus(inv);
  const claim = inv.claims.length ? inv.claims[inv.claims.length - 1] : null;
  const [more, setMore] = useState(false);
  const last = inv.followUps.slice(-2);
  const tel = (inv.phone ?? "").replace(/[^\d+]/g, "");
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{inv.customer}</p>
          <p className="truncate text-sm text-muted">
            {inv.job} · {invoiceNo(inv)}
          </p>
          {inv.email ? <p className="truncate text-sm text-subtle">{inv.email}</p> : null}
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
      {claim ? (
        <p className="rounded-md border border-in/40 bg-in/10 px-3 py-2 text-sm leading-relaxed text-fg">
          {inv.customer} says they paid by {payMethodLabel(claim.method)} on {claim.at.slice(5, 10)}. Check that the
          money arrived, then tap Mark paid.
        </p>
      ) : null}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          className="h-11 rounded-md bg-accent text-sm font-semibold text-accent-fg"
          onClick={onPaid}
        >
          Mark paid
        </button>
        <button
          type="button"
          aria-expanded={more}
          className="flex h-11 items-center justify-center gap-1 rounded-md border border-border px-4 text-sm text-fg"
          onClick={() => setMore((m) => !m)}
        >
          {more ? "Less" : "More"}
          <span aria-hidden className={`transition-transform ${more ? "rotate-180" : ""}`}>▾</span>
        </button>
      </div>
      <TextInvoice inv={inv} shop={shop} payLink={payLink} onTexted={onTexted} />
      {more ? (
        <div className="flex flex-col gap-2 border-t border-border pt-3">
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
          <SendButtons inv={inv} mailReady={mailReady} onSend={onSend} />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={`h-11 rounded-md border border-border text-sm text-fg ${tel ? "" : "col-span-2"}`}
              onClick={onInvoice}
            >
              See invoice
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
              I called
            </button>
            <button
              type="button"
              className="h-11 rounded-md border border-border text-sm text-fg"
              onClick={() => onFollow("texted")}
            >
              I texted
            </button>
          </div>
          {children}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-muted"
              aria-label={`Edit ${inv.customer}, ${inv.job}`}
              onClick={onEdit}
            >
              <Pencil className="size-4" />
              Edit
            </button>
            <button
              type="button"
              className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-muted"
              aria-label={`Remove ${inv.customer}`}
              onClick={onRemove}
            >
              <Trash2 className="size-4" />
              Remove
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speechCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Say a job out loud ("Alvarez owes 1200 for the backyard slab"), check the draft, then save. */
function VoiceLog({
  onOwed,
  onEntry,
}: {
  onOwed: (x: { customer: string; job: string; amount: number }) => void;
  onEntry: (x: { direction: Direction; amount: number; who: string; what: string; category: Category }) => void;
}) {
  const [said, setSaid] = useState("");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const rec = useRef<InstanceType<SpeechCtor> | null>(null);
  const [canListen, setCanListen] = useState(false);
  useEffect(() => setCanListen(Boolean(speechCtor())), []);

  const draft = said.trim() ? parseSpoken(said) : null;
  const missing = !draft
    ? ""
    : draft.amount == null
      ? "Say or type the amount."
      : draft.kind === "owed" && (!draft.customer || !draft.job)
        ? "Say who owes it and what the job was."
        : "";

  function listen() {
    const Ctor = speechCtor();
    if (!Ctor) return;
    if (listening) {
      rec.current?.stop();
      return;
    }
    setError("");
    setSaved("");
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      setSaid(text);
    };
    r.onerror = (e) => {
      setError(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "The microphone is blocked for this site. Allow it in your browser settings, or type it below."
          : e.error === "no-speech"
            ? "Didn't hear anything. Tap the mic and talk."
            : "The microphone stopped. Type it below instead.",
      );
    };
    r.onend = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  }

  function save() {
    if (!draft || draft.amount == null || missing) return;
    if (draft.kind === "owed") {
      onOwed({ customer: draft.customer, job: draft.job, amount: draft.amount });
      setSaved(`Saved: ${draft.customer} owes ${money(draft.amount)} for ${draft.job}.`);
    } else {
      onEntry({
        direction: draft.kind,
        amount: draft.amount,
        who: draft.who,
        what: draft.what || (draft.kind === "in" ? "Job payment" : "Expense"),
        category: draft.kind === "out" ? draft.category : "job",
      });
      setSaved(`Saved: ${money(draft.amount)} ${draft.kind === "in" ? "came in" : "went out"}${draft.what ? ` for ${draft.what}` : ""}.`);
    }
    setSaid("");
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-accent/50 bg-surface px-3 py-3">
      <div className="flex items-center gap-3">
        {canListen ? (
          <button
            type="button"
            onClick={listen}
            aria-label={listening ? "Stop listening" : "Say a job"}
            className={`flex size-14 shrink-0 items-center justify-center rounded-full ${
              listening ? "animate-pulse bg-out text-bg" : "bg-accent text-accent-fg"
            }`}
          >
            <Mic className="size-6" />
          </button>
        ) : null}
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold tracking-tight">
            {listening ? "Listening…" : canListen ? "Say it, don't type it" : "Type it like you'd say it"}
          </h2>
          <p className="text-sm leading-relaxed text-muted">
            "Alvarez owes 1200 for the backyard slab." "Kim paid me 800." "Spent 85 on gas."
          </p>
        </div>
      </div>
      <input
        aria-label="What you said"
        value={said}
        onChange={(e) => {
          setSaid(e.target.value);
          setSaved("");
        }}
        placeholder={canListen ? "Or type it here" : "Alvarez owes 1200 for the backyard slab"}
        className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
      />
      {error ? <p className="text-sm text-out">{error}</p> : null}
      {draft ? (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-bg px-3 py-2">
          <p className="text-xs font-semibold tracking-widest text-accent uppercase">
            {draft.kind === "owed" ? "Someone owes you" : draft.kind === "in" ? "Money in" : "Money out"}
          </p>
          <p className="text-base text-fg">
            {draft.kind === "owed"
              ? `${draft.customer || "Who?"} · ${draft.job || "What job?"}`
              : `${draft.what || (draft.kind === "in" ? "Job payment" : "Expense")}${draft.who ? ` · ${draft.who}` : ""}${
                  draft.kind === "out" ? ` · ${categoryLabel(draft.category)}` : ""
                }`}
          </p>
          <p className={`font-display text-2xl font-semibold ${draft.kind === "out" ? "text-out" : draft.kind === "in" ? "text-in" : "text-accent"}`}>
            {draft.amount != null ? money(draft.amount) : "$?"}
          </p>
          {missing ? <p className="text-sm text-out">{missing}</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="h-11 rounded-md border border-border text-sm text-fg" onClick={() => setSaid("")}>
              Clear
            </button>
            <button
              type="button"
              disabled={Boolean(missing)}
              className="h-11 rounded-md bg-accent text-sm font-semibold text-accent-fg disabled:opacity-50"
              onClick={save}
            >
              Save it
            </button>
          </div>
        </div>
      ) : null}
      {saved ? (
        <p className="text-sm text-in" aria-live="polite">
          {saved}
        </p>
      ) : null}
    </section>
  );
}

/** Every review customers left, with a switch to hide each one from the public page. */
function ReviewsList({ asks, book }: { asks: Asks; book: Book }) {
  const list = asks.reviews;
  const avg = list.length ? list.reduce((n, r) => n + r.stars, 0) / list.length : 0;
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-3 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl font-semibold tracking-tight">Reviews</h2>
        {list.length ? (
          <p className="text-sm text-muted">
            {avg.toFixed(1)} ★ from {list.length}
          </p>
        ) : null}
      </div>
      {list.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted">
          No reviews yet. When you mark a job paid, tap "Text for a review" on it under Owed, in the Paid list.
        </p>
      ) : (
        <ul className="flex flex-col">
          {list.map((r) => {
            const job = book.invoices.find((i) => i.id === r.invoiceId)?.job ?? "";
            return (
              <li key={r.id} className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
                <p className="text-sm text-accent" aria-label={`${r.stars} of 5 stars`}>
                  {"★".repeat(r.stars)}
                  <span className="text-subtle">{"★".repeat(5 - r.stars)}</span>
                </p>
                {r.body ? <p className="text-sm leading-relaxed text-fg">“{r.body}”</p> : null}
                <p className="text-xs text-muted">
                  {r.name}
                  {job ? ` · ${job}` : ""}
                </p>
                <label className="flex items-center gap-2 text-sm text-muted">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--color-accent)]"
                    checked={r.public}
                    onChange={(e) => void asks.show(r.id, e.target.checked).catch(() => undefined)}
                  />
                  Show on my page
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type Pics = ReturnType<typeof usePhotos>;
type Asks = ReturnType<typeof useReviews>;

/** After a job is paid: ask the customer for a review, or show the one they left. */
function ReviewAsk({ inv, shop, asks, mailReady }: { inv: Invoice; shop: string; asks: Asks; mailReady: boolean | null }) {
  const review = asks.reviews.find((r) => r.invoiceId === inv.id);
  const [busy, setBusy] = useState<null | "text" | "email">(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const sent = inv.sends.filter((x) => x.kind === "review").at(-1);

  if (review) {
    return (
      <div className="flex flex-col gap-1 rounded-md border border-border bg-bg px-3 py-2">
        <p className="text-sm text-accent" aria-label={`${review.stars} of 5 stars`}>
          {"★".repeat(review.stars)}
          <span className="text-subtle">{"★".repeat(5 - review.stars)}</span>
        </p>
        {review.body ? <p className="text-sm leading-relaxed text-fg">“{review.body}”</p> : null}
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            className="size-5 accent-[var(--color-accent)]"
            checked={review.public}
            onChange={(e) => void asks.show(review.id, e.target.checked).catch(() => undefined)}
          />
          Show on my public page
        </label>
      </div>
    );
  }

  async function text() {
    setBusy("text");
    setMsg(null);
    try {
      const url = await asks.link(inv.id);
      if (!url) throw new Error("Couldn't make the review link. Try again.");
      const first = inv.customer.split(" ")[0] || inv.customer;
      window.location.href = smsHref(
        inv.phone ?? "",
        `Hi ${first}, thanks for choosing ${shop || "us"}! Would you leave a quick review? ${url}`,
      );
      setMsg({ ok: true, text: "Your texting app opened with the review link. It's sent once you press send there." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't make the review link." });
    } finally {
      setBusy(null);
    }
  }

  async function email() {
    setBusy("email");
    setMsg(null);
    try {
      const r = await asks.email(inv.id);
      setMsg(r.ok ? { ok: true, text: "Review request sent. Resend accepted it." } : { ok: false, text: r.error ?? "It did not send." });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : "Could not reach the server. Nothing was sent." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy !== null}
          className="flex h-11 items-center justify-center gap-2 rounded-md border border-accent text-sm font-semibold text-fg disabled:opacity-60"
          onClick={text}
        >
          <MessageSquare className="size-4" />
          Text for a review
        </button>
        <button
          type="button"
          disabled={busy !== null || !isEmail(inv.email) || mailReady === false}
          className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg disabled:opacity-50"
          onClick={email}
        >
          <Mail className="size-4" />
          {busy === "email" ? "Sending" : "Email for a review"}
        </button>
      </div>
      {msg ? (
        <p className={`text-sm ${msg.ok ? "text-in" : "text-out"}`} aria-live="polite">
          {msg.text}
        </p>
      ) : sent ? (
        <p className={`text-sm ${sent.status === "accepted" ? "text-muted" : "text-out"}`}>
          {sent.status === "accepted"
            ? `Review request emailed ${whenText(sent.at)} to ${sent.to}. No review yet.`
            : `Review request did not send (${whenText(sent.at)}). ${sent.error ?? ""}`}
        </p>
      ) : (
        <p className="text-sm text-muted">Paid. Ask {inv.customer} for a review while the job is fresh.</p>
      )}
    </div>
  );
}

/** Before and after photos for one job. Shown on the public page unless the owner hides them. */
function JobPhotos({ inv, pics }: { inv: Invoice; pics: Pics }) {
  const mine = pics.photos.filter((p) => p.invoiceId === inv.id);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const shown = mine.length === 0 || mine[0].public;
  const busy = pics.busy === inv.id;

  if (!open) {
    return (
      <button
        type="button"
        className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg"
        onClick={() => setOpen(true)}
      >
        <Camera className="size-4" />
        {mine.length ? `Photos (${mine.length})` : "Add before and after photos"}
      </button>
    );
  }

  async function add(kind: PhotoKind, files: File[]) {
    if (!files.length) return;
    setError("");
    try {
      await pics.add(inv.id, kind, files);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That photo didn't upload. Try again.");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border bg-bg p-3">
      {(["before", "after"] as const).map((kind) => (
        <PhotoRow
          key={kind}
          kind={kind}
          photos={mine.filter((p) => p.kind === kind)}
          busy={busy}
          onAdd={(files) => add(kind, files)}
          onRemove={(id) => void pics.remove(id).catch(() => setError("Couldn't remove it. Try again."))}
        />
      ))}
      {busy ? <p className="text-sm text-muted">Uploading…</p> : null}
      {error ? <p className="text-sm text-out">{error}</p> : null}
      {mine.length ? (
        <label className="flex items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            className="size-5 accent-[var(--color-accent)]"
            checked={shown}
            onChange={(e) => void pics.show(inv.id, e.target.checked).catch(() => setError("Couldn't change that. Try again."))}
          />
          Show these on my public page (without the customer's name)
        </label>
      ) : null}
      <button type="button" className="h-10 text-sm text-muted" onClick={() => setOpen(false)}>
        Done
      </button>
    </div>
  );
}

function PhotoRow({
  kind,
  photos,
  busy,
  onAdd,
  onRemove,
}: {
  kind: PhotoKind;
  photos: MyPhoto[];
  busy: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = kind === "before" ? "Before" : "After";
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold tracking-widest text-accent uppercase">{label}</p>
      <div className="flex flex-wrap gap-2">
        {photos.map((p) => (
          <div key={p.id} className="relative">
            <img src={p.thumb} alt={`${label} photo`} className="size-20 rounded-md border border-border object-cover" />
            <button
              type="button"
              aria-label={`Remove ${label.toLowerCase()} photo`}
              className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full border border-border bg-surface text-muted"
              onClick={() => onRemove(p.id)}
            >
              <Trash2 className="size-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          disabled={busy}
          aria-label={`Add ${label.toLowerCase()} photo`}
          className="flex size-20 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border text-xs text-muted disabled:opacity-50"
          onClick={() => input.current?.click()}
        >
          <Plus className="size-4" />
          Add
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          aria-hidden
          tabIndex={-1}
          data-kind={kind}
          onChange={(e) => {
            // Copy first: clearing the input empties its live file list.
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            onAdd(files);
          }}
        />
      </div>
    </div>
  );
}

/** Text the customer a link to this job's pay page, from the owner's own phone. */
function TextInvoice({
  inv,
  shop,
  payLink,
  onTexted,
}: {
  inv: Invoice;
  shop: string;
  payLink: (invoiceId: string) => Promise<string | null>;
  onTexted: () => void;
}) {
  const [busy, setBusy] = useState<null | "text" | "copy">(null);
  const [msg, setMsg] = useState("");

  async function get(kind: "text" | "copy") {
    setBusy(kind);
    setMsg("");
    try {
      const url = await payLink(inv.id);
      if (!url) {
        setMsg("Couldn't make the pay link. Try again.");
        return null;
      }
      return url;
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't make the pay link. Try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button
          type="button"
          disabled={busy !== null}
          className="flex h-11 items-center justify-center gap-2 rounded-md border border-accent text-sm font-semibold text-fg disabled:opacity-60"
          onClick={async () => {
            const url = await get("text");
            if (!url) return;
            const first = inv.customer.split(" ")[0] || inv.customer;
            const body = `Hi ${first}, here's your invoice from ${shop || "us"} for ${money(inv.amount)} (${inv.job}). See it and pay here: ${url}`;
            onTexted();
            window.location.href = smsHref(inv.phone ?? "", body);
            setMsg("Your texting app opened with the pay link. It's sent once you press send there.");
          }}
        >
          <MessageSquare className="size-4" />
          {busy === "text" ? "Making the link" : "Text invoice"}
        </button>
        <button
          type="button"
          disabled={busy !== null}
          aria-label="Copy pay link"
          className="flex h-11 items-center justify-center gap-2 rounded-md border border-border px-3 text-sm text-fg disabled:opacity-60"
          onClick={async () => {
            const url = await get("copy");
            if (!url) return;
            try {
              await navigator.clipboard.writeText(url);
              setMsg("Pay link copied.");
            } catch {
              setMsg(url);
            }
          }}
        >
          <Link2 className="size-4" />
          Copy link
        </button>
      </div>
      {msg ? <p className="break-all text-sm text-muted">{msg}</p> : null}
    </div>
  );
}

function EditJobForm({
  inv,
  onCancel,
  onSave,
}: {
  inv: Invoice;
  onCancel: () => void;
  onSave: (input: { job: string; amount: number; date: string; phone: string; email: string }) => void;
}) {
  const [job, setJob] = useState(inv.job);
  const [phone, setPhone] = useState(inv.phone ?? "");
  const [email, setEmail] = useState(inv.email ?? "");
  const [amount, setAmount] = useState(String(inv.amount));
  const [when, setWhen] = useState(inv.date);
  const [error, setError] = useState("");

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-accent/60 bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(amount);
        if (!job.trim() || !Number.isFinite(n) || n <= 0 || !when) {
          setError("Need the job, a date, and an amount above zero.");
          return;
        }
        if (email.trim() && !isEmail(email)) {
          setError("That email doesn't look right.");
          return;
        }
        onSave({ job: job.trim(), amount: Math.round(n * 100) / 100, date: when, phone: phone.trim(), email: email.trim() });
      }}
    >
      <p className="font-medium text-fg">Edit {inv.customer}</p>
      <Field label="Job" value={job} onChange={setJob} placeholder="Backyard slab" />
      <Field label="Phone" value={phone} onChange={setPhone} placeholder="(310) 555-0190" />
      <Field label="Email" value={email} onChange={setEmail} placeholder="customer@example.com" type="email" />
      <label className="flex flex-col gap-1 text-sm text-muted">
        Amount
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm text-muted">
        Job date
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
  onSave: (input: { customer: string; job: string; amount: number; date: string; phone: string; email: string }) => void;
}) {
  const [customer, setCustomer] = useState("");
  const [email, setEmail] = useState("");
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
        if (email.trim() && !isEmail(email)) {
          setError("That email doesn't look right.");
          return;
        }
        onSave({
          customer: customer.trim(),
          job: job.trim(),
          amount: Math.round(n * 100) / 100,
          date: when,
          phone: phone.trim(),
          email: email.trim(),
        });
      }}
    >
      <p className="font-medium text-fg">Who owes you</p>
      <Field label="Customer" value={customer} onChange={setCustomer} placeholder="Alvarez" />
      <Field label="Phone" value={phone} onChange={setPhone} placeholder="(310) 555-0190" />
      <Field label="Email (for the invoice)" value={email} onChange={setEmail} placeholder="customer@example.com" type="email" />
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

function InvoiceSheet({
  book,
  inv,
  mailReady,
  onSend,
  onClose,
}: {
  book: Book;
  inv: Invoice;
  mailReady: boolean | null;
  onSend: SendFn;
  onClose: () => void;
}) {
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
          {inv.email ? <p className="text-sm text-neutral-600">{inv.email}</p> : null}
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
          Pay {book.shop || "the company"} directly. Jobbook does not take the money.
        </p>
        {!inv.paid ? (
          <div className="no-print border-t border-neutral-200 pt-4">
            <SendButtons inv={inv} mailReady={mailReady} onSend={onSend} tone="paper" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  type?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-muted">
      {label}
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
      />
    </label>
  );
}

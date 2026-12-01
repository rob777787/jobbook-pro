import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Copy, Phone } from "lucide-react";
import { getPayPage, sayIPaid } from "@/lib/book.functions";
import { type PayMethod, venmoHref } from "@/lib/jobbook";

export const Route = createFileRoute("/pay/$token")({
  loader: ({ params }) => getPayPage({ data: { token: params.token } }),
  head: () => ({ meta: [{ title: "Invoice" }, { name: "robots", content: "noindex" }] }),
  component: PayPage,
});

function pretty(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function PayPage() {
  const inv = Route.useLoaderData();
  const { token } = Route.useParams();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!inv) {
    return (
      <main className="min-h-dvh bg-bg px-4 pt-16 text-fg">
        <p className="mx-auto max-w-md text-center text-muted">This invoice link is not valid anymore. Please ask the company for a new one.</p>
      </main>
    );
  }

  async function paid(method: PayMethod) {
    setBusy(true);
    try {
      const r = await sayIPaid({ data: { token, method } });
      setMsg(r.message);
    } catch {
      setMsg("Could not reach the server. Please tell the company directly that you paid.");
    } finally {
      setBusy(false);
    }
  }

  const tel = inv.phone.replace(/[^\d+]/g, "");
  const note = `${inv.job} (invoice ${inv.number})`;
  const anyWay = inv.pay.card || inv.pay.venmo || inv.pay.zelle;

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pt-8 pb-16">
        <header className="flex flex-col gap-1">
          <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">Invoice {inv.number}</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">{inv.shop || "Your contractor"}</h1>
          {inv.city ? <p className="text-sm text-muted">{inv.city}</p> : null}
        </header>

        <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-4 py-4">
          <p className="text-sm text-muted">For {inv.customer}</p>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-lg text-fg">{inv.job}</p>
            <p className="font-display text-3xl font-semibold text-accent">{inv.amountText}</p>
          </div>
          <p className="text-sm text-muted">
            Billed {pretty(inv.billed)}. Due {pretty(inv.due)}.
          </p>
          {inv.paid ? (
            <p className="text-sm font-semibold text-in">Paid. Thank you.</p>
          ) : inv.overdueDays > 0 ? (
            <p className="text-sm text-out">{inv.overdueDays} days past due.</p>
          ) : null}
        </section>

        {!inv.paid ? (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl font-semibold tracking-tight">Pay {inv.shop || "the company"}</h2>
            {!anyWay ? (
              <p className="text-sm text-muted">Pay the company directly{inv.phone ? ` or call ${inv.phone}` : ""}.</p>
            ) : null}
            {inv.pay.card ? (
              <a href={inv.pay.card} rel="noopener noreferrer" className="flex h-12 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-fg">
                Pay {inv.amountText} by card
              </a>
            ) : null}
            {inv.pay.venmo ? (
              <a
                href={venmoHref(inv.pay.venmo, inv.amount, note)}
                rel="noopener noreferrer"
                className="flex h-12 items-center justify-center rounded-lg border border-border bg-surface text-sm font-medium text-fg"
              >
                Pay with Venmo (@{inv.pay.venmo})
              </a>
            ) : null}
            {inv.pay.zelle ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface px-3 py-3">
                <p className="text-sm text-fg">Zelle {inv.amountText} to <span className="font-semibold">{inv.pay.zelle}</span> from your bank's app.</p>
                <button
                  type="button"
                  className="flex h-11 items-center justify-center gap-2 rounded-md border border-border text-sm text-fg"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(inv.pay.zelle ?? "");
                      setCopied(true);
                    } catch {
                      setCopied(false);
                    }
                  }}
                >
                  <Copy className="size-4" /> {copied ? "Copied" : "Copy Zelle address"}
                </button>
              </div>
            ) : null}

            {anyWay ? (
              <div className="flex flex-col gap-2 pt-2">
                <p className="text-sm text-muted">Already paid? Let them know so they can check and mark it paid.</p>
                {msg ? (
                  <p className="text-sm text-in" aria-live="polite">{msg}</p>
                ) : inv.claimed ? (
                  <p className="text-sm text-muted">You told them you paid. They will mark it paid once they see it.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {(["card", "venmo", "zelle"] as const)
                      .filter((m) => (m === "card" ? inv.pay.card : m === "venmo" ? inv.pay.venmo : inv.pay.zelle))
                      .map((m) => (
                        <button
                          key={m}
                          type="button"
                          disabled={busy}
                          className="h-11 rounded-md border border-border text-sm text-fg disabled:opacity-50"
                          onClick={() => paid(m)}
                        >
                          I paid by {m === "card" ? "card" : m === "venmo" ? "Venmo" : "Zelle"}
                        </button>
                      ))}
                  </div>
                )}
              </div>
            ) : null}
          </section>
        ) : null}

        {tel ? (
          <a href={`tel:${tel}`} className="flex h-11 items-center justify-center gap-2 text-sm text-muted">
            <Phone className="size-4" /> Questions? Call {inv.phone}
          </a>
        ) : null}
        <p className="text-center text-xs text-subtle">Payments go straight to {inv.shop || "the company"}. Jobbook never holds your money.</p>
      </div>
    </main>
  );
}

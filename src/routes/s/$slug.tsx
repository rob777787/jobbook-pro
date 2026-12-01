import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { MessageSquare, Phone, Star } from "lucide-react";
import { getSite } from "@/lib/site.functions";
import type { PublicWork } from "@/lib/site.server";

export const Route = createFileRoute("/s/$slug")({
  loader: ({ params }) => getSite({ data: { slug: params.slug } }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.shop}${loaderData.city ? `, ${loaderData.city}` : ""}` : "Not found" },
      ...(loaderData?.line ? [{ name: "description", content: loaderData.line }] : []),
    ],
  }),
  component: PublicSitePage,
});

function monthText(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function PublicSitePage() {
  const site = Route.useLoaderData();
  if (!site) {
    return (
      <main className="min-h-dvh bg-bg px-4 pt-16 text-fg">
        <p className="mx-auto max-w-md text-center text-muted">This page isn't available.</p>
      </main>
    );
  }
  const tel = site.phone.replace(/[^\d+]/g, "");
  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-12 px-5 pt-8 pb-28">
        <header className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted">{site.city}</p>
          {tel ? (
            <a
              href={`tel:${tel}`}
              className="inline-flex h-11 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-fg"
            >
              <Phone className="size-4" aria-hidden />
              Call
            </a>
          ) : null}
        </header>

        <section className="flex flex-col gap-4">
          <h1 className="font-display text-5xl leading-none font-semibold tracking-tight">{site.shop}</h1>
          {site.rating ? (
            <p className="flex items-center gap-2 text-base text-fg">
              <Stars n={Math.round(site.rating.average)} />
              <span>
                {site.rating.average.toFixed(1)} from {site.rating.count} customer{site.rating.count === 1 ? "" : "s"}
              </span>
            </p>
          ) : null}
          {site.line ? <p className="max-w-xl text-lg leading-relaxed text-muted">{site.line}</p> : null}
          {site.phone ? <p className="text-base text-fg">{site.phone}</p> : null}
        </section>

        {site.services.length ? (
          <section className="flex flex-col gap-4 border-t border-border pt-8">
            <h2 className="font-display text-2xl font-semibold tracking-tight">What we do</h2>
            <ol className="flex flex-col">
              {site.services.map((service, i) => (
                <li key={`${i}-${service}`} className="flex gap-4 border-b border-border py-4 last:border-b-0">
                  <span className="font-display text-lg text-accent">0{i + 1}</span>
                  <span className="text-lg text-fg">{service}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {site.reviews.length ? (
          <section className="flex flex-col gap-4 border-t border-border pt-8">
            <h2 className="font-display text-2xl font-semibold tracking-tight">What customers say</h2>
            <ul className="flex flex-col">
              {site.reviews.map((r, i) => (
                <li key={i} className="flex flex-col gap-2 border-b border-border py-4 last:border-b-0">
                  <Stars n={r.stars} />
                  {r.body ? <p className="text-lg leading-relaxed text-fg">{r.body}</p> : null}
                  <p className="text-sm text-muted">
                    {r.name}
                    {r.job ? ` · ${r.job}` : ""} · {monthText(r.month)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {site.work.length ? (
          <section className="flex flex-col gap-6 border-t border-border pt-8">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Before and after</h2>
            {site.work.map((w) => (
              <WorkCard key={w.invoiceId} work={w} />
            ))}
          </section>
        ) : null}
      </div>

      {tel ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-border bg-bg/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto grid max-w-3xl grid-cols-2 gap-2">
            <a
              href={`tel:${tel}`}
              className="flex h-12 items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-accent-fg"
            >
              <Phone className="size-4" aria-hidden />
              Call for a quote
            </a>
            <a
              href={`sms:${tel}`}
              className="flex h-12 items-center justify-center gap-2 rounded-lg border border-border text-sm font-medium text-fg"
            >
              <MessageSquare className="size-4" aria-hidden />
              Text us
            </a>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5" role="img" aria-label={`${n} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`size-4 ${i <= n ? "fill-accent text-accent" : "text-subtle"}`} strokeWidth={1.5} />
      ))}
    </span>
  );
}

function WorkCard({ work }: { work: PublicWork }) {
  const hasBoth = work.before.length > 0 && work.after.length > 0;
  const [side, setSide] = useState<"before" | "after">(work.after.length ? "after" : "before");
  const shown = work[side];
  return (
    <article className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-medium text-fg">{work.job}</h3>
        <p className="shrink-0 text-sm text-muted">{monthText(work.month)}</p>
      </div>
      {hasBoth ? (
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1" role="tablist" aria-label={`${work.job} photos`}>
          {(["before", "after"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={side === k}
              onClick={() => setSide(k)}
              className={`h-10 rounded-md text-sm font-medium ${side === k ? "bg-accent text-accent-fg" : "text-muted"}`}
            >
              {k === "before" ? "Before" : "After"}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs font-semibold tracking-widest text-accent uppercase">{work.after.length ? "After" : "Before"}</p>
      )}
      <div className="flex snap-x gap-2 overflow-x-auto">
        {shown.map((src, i) => (
          <img
            key={src}
            src={src}
            alt={`${work.job}, ${side} ${i + 1}`}
            loading="lazy"
            className="aspect-[4/3] w-full shrink-0 snap-start rounded-lg border border-border object-cover"
          />
        ))}
      </div>
    </article>
  );
}

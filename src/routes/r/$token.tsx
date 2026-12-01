import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Star } from "lucide-react";
import { getReviewPage, sendReview } from "@/lib/site.functions";

export const Route = createFileRoute("/r/$token")({
  loader: ({ params }) => getReviewPage({ data: { token: params.token } }),
  head: () => ({ meta: [{ title: "Leave a review" }, { name: "robots", content: "noindex" }] }),
  component: ReviewPageView,
});

function ReviewPageView() {
  const page = Route.useLoaderData();
  const { token } = Route.useParams();
  const [stars, setStars] = useState(page?.existing?.stars ?? 0);
  const [body, setBody] = useState(page?.existing?.body ?? "");
  const [name, setName] = useState(page?.existing?.name ?? page?.firstName ?? "");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState("");

  if (!page) {
    return (
      <main className="min-h-dvh bg-bg px-4 pt-16 text-fg">
        <p className="mx-auto max-w-md text-center text-muted">This review link is not valid anymore.</p>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-5 pt-10 pb-16">
        <header className="flex flex-col gap-2">
          <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">{page.job}</p>
          <h1 className="font-display text-3xl leading-tight font-semibold tracking-tight">How did {page.shop} do?</h1>
        </header>
        {done ? (
          <p className="rounded-lg border border-border bg-surface px-4 py-4 text-base leading-relaxed">{done}</p>
        ) : !page.paid ? (
          <p className="text-muted">This job isn't finished in their book yet. Please try this link again later.</p>
        ) : (
          <form
            className="flex flex-col gap-5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!stars) {
                setError("Tap the stars first.");
                return;
              }
              setBusy(true);
              setError("");
              try {
                const r = await sendReview({ data: { token, stars, body, name } });
                if (r.ok) setDone(r.message);
                else setError(r.message);
              } catch {
                setError("Could not reach the server. Try again.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="flex justify-between gap-1" role="radiogroup" aria-label="Stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={stars === n}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  onClick={() => setStars(n)}
                  className="flex size-14 items-center justify-center rounded-lg"
                >
                  <Star className={`size-10 ${n <= stars ? "fill-accent text-accent" : "text-subtle"}`} strokeWidth={1.5} />
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-sm text-muted">
              A few words (optional)
              <textarea
                value={body}
                maxLength={800}
                rows={4}
                onChange={(e) => setBody(e.target.value)}
                placeholder="On time, clean work, fair price."
                className="rounded-md border border-border bg-surface px-3 py-2 text-base text-fg outline-none placeholder:text-subtle"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm text-muted">
              Your name, as it shows on their page
              <input
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                className="h-11 rounded-md border border-border bg-surface px-3 text-base text-fg outline-none"
              />
            </label>
            {error ? <p className="text-sm text-out">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="h-12 rounded-lg bg-accent text-sm font-semibold text-accent-fg disabled:opacity-60"
            >
              {busy ? "Sending" : page.existing ? "Update my review" : "Post my review"}
            </button>
            <p className="text-xs leading-relaxed text-subtle">
              Your review shows on {page.shop}'s page with your name and the job. Your address and what you paid are never shown.
            </p>
          </form>
        )}
      </div>
    </main>
  );
}

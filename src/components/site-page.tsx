import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Phone } from "lucide-react";
import { type Book, recentJobs } from "@/lib/jobbook";
import { useBook } from "@/lib/use-book";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export function SitePage() {
  const { user } = useCurrentUserState();
  const { book, touch } = useBook(user && !user.isDevFallback ? user.id : null);
  const [editing, setEditing] = useState(false);
  const jobs = recentJobs(book);
  const services = book.services.map((s) => s.trim()).filter(Boolean);
  const tel = book.phone.replace(/[^\d+]/g, "");

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-14 px-5 pt-8 pb-20">
        {book.sample ? (
          <p className="text-sm leading-relaxed text-muted">
            Sample company, so you can see a finished site. Edit it and this note goes away.
          </p>
        ) : null}

        <header className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted">{book.city.trim() || "Your city"}</p>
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
          <h1 className="font-display text-5xl leading-none font-semibold tracking-tight">
            {book.shop.trim() || "Your company"}
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            {book.line.trim() || "What you do, in one sentence."}
          </p>
          {book.phone.trim() ? <p className="text-base text-fg">{book.phone}</p> : null}
        </section>

        <section className="flex flex-col gap-4 border-t border-border pt-8">
          <h2 className="font-display text-2xl font-semibold tracking-tight">What we do</h2>
          {services.length === 0 ? (
            <p className="text-sm text-muted">Add three kinds of work when you edit the site.</p>
          ) : (
            <ol className="flex flex-col">
              {services.map((service, i) => (
                <li key={`${i}-${service}`} className="flex gap-4 border-b border-border py-4 last:border-b-0">
                  <span className="font-display text-lg text-accent">0{i + 1}</span>
                  <span className="text-lg text-fg">{service}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="flex flex-col gap-4 border-t border-border pt-8">
          <h2 className="font-display text-2xl font-semibold tracking-tight">Recent work</h2>
          {jobs.length === 0 ? (
            <p className="text-sm leading-relaxed text-muted">
              Paid jobs from the book show up here. Customers never see the dollar amounts.
            </p>
          ) : (
            <ul className="flex flex-col">
              {jobs.map((job) => (
                <li key={job.id} className="flex items-baseline justify-between gap-4 border-b border-border py-4">
                  <span className="text-lg text-fg">{job.what}</span>
                  <span className="shrink-0 text-sm text-muted">{job.who}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {editing ? (
          <SiteForm book={book} onCancel={() => setEditing(false)} onSave={(next) => touch(next)} />
        ) : (
          <div className="flex flex-col gap-3 border-t border-border pt-8 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              className="h-12 rounded-md border border-border px-4 text-sm font-medium text-fg"
              onClick={() => setEditing(true)}
            >
              Edit this site
            </button>
            <Link to="/book" className="text-sm text-muted underline decoration-border underline-offset-4">
              The book
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}

function SiteForm({
  book,
  onCancel,
  onSave,
}: {
  book: Book;
  onCancel: () => void;
  onSave: (next: Book) => void;
}) {
  const [shop, setShop] = useState(book.shop);
  const [city, setCity] = useState(book.city);
  const [phone, setPhone] = useState(book.phone);
  const [line, setLine] = useState(book.line);
  const [services, setServices] = useState<[string, string, string]>([...book.services]);

  return (
    <form
      className="flex flex-col gap-3 border-t border-border pt-8"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...book,
          shop: shop.trim() || "My company",
          city: city.trim(),
          phone: phone.trim(),
          line: line.trim(),
          services: [services[0].trim(), services[1].trim(), services[2].trim()],
        });
        onCancel();
      }}
    >
      <h2 className="font-display text-2xl font-semibold tracking-tight">Edit this site</h2>
      <Field label="Company" value={shop} onChange={setShop} placeholder="North Gate Concrete" />
      <Field label="City" value={city} onChange={setCity} placeholder="Harbor City" />
      <Field label="Phone" value={phone} onChange={setPhone} placeholder="(310) 555-0148" />
      <label className="flex flex-col gap-1 text-sm text-muted">
        One sentence
        <textarea
          value={line}
          rows={3}
          placeholder="What you do, in one sentence."
          onChange={(e) => setLine(e.target.value)}
          className="rounded-md border border-border bg-bg px-3 py-3 text-base leading-relaxed text-fg outline-none placeholder:text-subtle"
        />
      </label>
      {services.map((service, i) => (
        <Field
          key={i}
          label={`Work ${i + 1}`}
          value={service}
          placeholder="Driveways and aprons"
          onChange={(value) => {
            const next: [string, string, string] = [...services];
            next[i] = value;
            setServices(next);
          }}
        />
      ))}
      <div className="grid grid-cols-2 gap-2 pt-2">
        <button type="button" className="h-12 rounded-md border border-border text-sm text-fg" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="h-12 rounded-md bg-accent text-sm font-semibold text-accent-fg">
          Save site
        </button>
      </div>
    </form>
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
        className="h-12 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none placeholder:text-subtle"
      />
    </label>
  );
}

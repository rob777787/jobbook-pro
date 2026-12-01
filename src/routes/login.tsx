import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/login")({ component: LoginPage });

function LoginPage() {
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isPending && user && !user.isDevFallback) void navigate({ to: "/book" });
  }, [isPending, user, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const address = email.trim();
    if (!address || password.length < 8) {
      setError("Need your email and a password of at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const res =
        mode === "up"
          ? await authClient.signUp.email({ email: address, password, name: address.split("@")[0] || "Owner" })
          : await authClient.signIn.email({ email: address, password });
      if (res.error) {
        const code = res.error.code ?? "";
        setError(
          code === "INVALID_EMAIL_OR_PASSWORD"
            ? "That email and password don't match."
            : code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
              ? "That email already has a book. Sign in instead."
              : (res.error.message ?? "That didn't work. Try again."),
        );
        return;
      }
      await navigate({ to: "/book" });
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 pt-12 pb-16">
        <header className="flex flex-col gap-2">
          <p className="font-display text-xs font-semibold tracking-widest text-accent uppercase">The book</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">
            {mode === "in" ? "Sign in" : "Make your book"}
          </h1>
          <p className="text-sm leading-relaxed text-muted">
            Your book lives on your account, so it is the same on every phone. If this phone already has a book
            saved, it moves to your account the first time you sign in.
          </p>
        </header>
        <form className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" onSubmit={submit}>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Email
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted">
            Password
            <input
              type="password"
              autoComplete={mode === "in" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 rounded-md border border-border bg-bg px-3 text-base text-fg outline-none"
            />
          </label>
          {error ? <p className="text-sm text-out">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="h-12 rounded-lg bg-accent text-sm font-semibold text-accent-fg disabled:opacity-60"
          >
            {busy ? "One moment" : mode === "in" ? "Sign in" : "Make my book"}
          </button>
        </form>
        <button
          type="button"
          className="h-11 text-sm text-muted"
          onClick={() => {
            setMode(mode === "in" ? "up" : "in");
            setError("");
          }}
        >
          {mode === "in" ? "New here? Make a book" : "Already have a book? Sign in"}
        </button>
        <Link to="/" className="text-center text-sm text-muted underline decoration-border underline-offset-4">
          Back to the site
        </Link>
      </div>
    </main>
  );
}

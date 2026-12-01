import { useCallback, useEffect, useRef, useState } from "react";
import { type Book, loadBook, normalize, readSaved, writeSaved } from "@/lib/jobbook";
import { emailCustomer, emailMeTheList, openMyBook, saveMyBook } from "@/lib/book.functions";
import type { OwnerNote } from "@/lib/book.server";

/** Which account the copy saved on this phone belongs to (set once it is on an account). */
const OWNER_KEY = "jobbook-v3-account";

function readOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

function writeOwner(id: string) {
  try {
    localStorage.setItem(OWNER_KEY, id);
  } catch {
    /* ignore */
  }
}

export type SyncState = "local" | "loading" | "saved" | "saving" | "offline";

/**
 * The book. Signed out: the copy saved on this phone (or the sample). Signed in:
 * the account's book on the server. The first time an account opens on a phone
 * that already has a saved book, that book is sent up once and becomes the
 * account's book. The phone copy is never erased.
 */
export function useBook(userId: string | null = null) {
  const [book, setBook] = useState<Book>(loadBook);
  const [ready, setReady] = useState(false);
  const [sync, setSync] = useState<SyncState>("local");
  const [mailReady, setMailReady] = useState<boolean | null>(null);
  const [lastNote, setLastNote] = useState<OwnerNote | null>(null);
  const [imported, setImported] = useState(false);
  const pending = useRef<Book | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const bookRef = useRef(book);
  bookRef.current = book;

  const ownsLocal = useCallback(() => {
    if (!userId) return true;
    const owner = readOwner();
    return !owner || owner === userId;
  }, [userId]);

  const keepLocal = useCallback(
    (next: Book) => {
      if (!userId) writeSaved(next);
      else if (readOwner() === userId) writeSaved(next);
    },
    [userId],
  );

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (!next || !userId) return;
    pending.current = null;
    setSync("saving");
    try {
      await saveMyBook({ data: { book: next } });
      setSync(pending.current ? "saving" : "saved");
    } catch {
      pending.current = pending.current ?? next;
      setSync("offline");
    }
  }, [userId]);

  const pull = useCallback(async () => {
    if (!userId) return;
    const phone = ownsLocal() ? readSaved() : null;
    const r = await openMyBook({ data: { phoneBook: readOwner() === userId ? null : phone } });
    const server = normalize(r.book);
    if (server && !pending.current) {
      setBook(server);
      if (phone && readOwner() !== userId && !r.imported) {
        // This phone had its own book and the account already had one. Keep the phone's copy aside, never erase it.
        try {
          localStorage.setItem("jobbook-v3-before-signin", JSON.stringify(phone));
        } catch {
          /* ignore */
        }
      }
      writeOwner(userId);
      writeSaved(server);
    }
    setImported(r.imported);
    setMailReady(r.mailReady);
    setLastNote(r.lastNote);
    setSync("saved");
  }, [userId, ownsLocal]);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      const saved = readSaved();
      if (saved) setBook(saved);
      setSync("local");
      setReady(true);
      return;
    }
    setSync("loading");
    pull()
      .catch(() => {
        if (cancelled) return;
        const saved = ownsLocal() ? readSaved() : null;
        if (saved) setBook(saved);
        setSync("offline");
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, pull, ownsLocal]);

  // Second phone: pick up changes when the app comes back to the front.
  useEffect(() => {
    if (!userId) return;
    const onVis = () => {
      if (document.visibilityState === "hidden") void flush();
      else if (!pending.current) void pull().catch(() => setSync("offline"));
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [userId, flush, pull]);

  const commit = useCallback(
    (next: Book) => {
      setBook(next);
      keepLocal(next);
      if (!userId) return;
      pending.current = next;
      setSync("saving");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), 600);
    },
    [userId, keepLocal, flush],
  );

  function touch(next: Book) {
    commit({ ...next, sample: false });
  }

  function replace(next: Book) {
    commit(next);
  }

  /** Save anything waiting, then ask the server to email the customer on that job. */
  async function sendToCustomer(invoiceId: string, kind: "invoice" | "reminder") {
    await flush();
    const r = await emailCustomer({ data: { invoiceId, kind } });
    const fresh = normalize(r.book);
    if (fresh && !pending.current) {
      setBook(fresh);
      keepLocal(fresh);
    }
    return { ok: r.ok, error: r.error };
  }

  async function sendOwnerList() {
    await flush();
    const r = await emailMeTheList();
    setLastNote(r.lastNote);
    return r;
  }

  return {
    book,
    ready,
    sync,
    mailReady,
    lastNote,
    imported,
    touch,
    replace,
    sendToCustomer,
    sendOwnerList,
    bookRef,
  };
}

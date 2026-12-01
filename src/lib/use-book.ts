import { useEffect, useState } from "react";
import { type Book, loadBook, readSaved, writeSaved } from "@/lib/jobbook";

export function useBook() {
  const [book, setBook] = useState<Book>(loadBook);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = readSaved();
    if (saved) setBook(saved);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    writeSaved(book);
  }, [book, ready]);

  function touch(next: Book) {
    setBook({ ...next, sample: false });
  }

  function replace(next: Book) {
    setBook(next);
  }

  return { book, ready, touch, replace };
}

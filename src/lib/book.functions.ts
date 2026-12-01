import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "./auth/middleware";

/** Load (or start) the signed-in owner's book. `phoneBook` is what this phone had saved, used only the first time. */
export const openMyBook = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ phoneBook: z.unknown().optional() }))
  .handler(async ({ context, data }) => {
    const { startBook, mailReady, lastOwnerNote } = await import("./book.server");
    const started = await startBook(context.userId, data.phoneBook ?? null);
    return {
      book: started.book,
      updatedAt: started.updatedAt,
      imported: started.imported,
      mailReady: mailReady(),
      lastNote: await lastOwnerNote(context.userId),
    };
  });

export const saveMyBook = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ book: z.unknown() }))
  .handler(async ({ context, data }) => {
    const { saveBook } = await import("./book.server");
    const saved = await saveBook(context.userId, data.book);
    return { updatedAt: saved.updatedAt };
  });

export const emailCustomer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ invoiceId: z.string().min(1).max(200), kind: z.enum(["invoice", "reminder"]) }))
  .handler(async ({ context, data }) => {
    const server = await import("./book.server");
    const r = await server.emailCustomer(context.userId, data.invoiceId, data.kind);
    return {
      ok: r.ok,
      error: r.ok ? null : r.error,
      book: r.book,
      updatedAt: r.updatedAt,
    };
  });

/** Email the owner's list to the owner's own address, now. */
export const emailMeTheList = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { sendOwnerList, lastOwnerNote } = await import("./book.server");
    const r = await sendOwnerList(context.userId, "asked");
    return { sent: r.sent, reason: r.reason, lastNote: await lastOwnerNote(context.userId) };
  });

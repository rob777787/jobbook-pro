import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "./auth/middleware";

/**
 * Load (or start) the signed-in owner's book. `phoneBook` is what this phone had
 * saved, used only the first time. When the free stretch is over and there is no
 * active plan, the book is not sent: it stays closed until the plan starts.
 */
export const openMyBook = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ phoneBook: z.unknown().optional() }))
  .handler(async ({ context, data }) => {
    const server = await import("./book.server");
    const access = await server.accessFor(context.userId);
    const stripeReady = Boolean(access.payUrl);
    if (access.state === "locked") {
      return {
        book: null,
        siteUrl: null,
        updatedAt: null,
        imported: false,
        mailReady: server.mailReady(),
        textReady: server.textReady(),
        from: null,
        notes: [],
        access,
        stripeReady,
      };
    }
    const started = await server.startBook(context.userId, data.phoneBook ?? null);
    let siteUrl: string | null = null;
    if (!started.book.sample) {
      const site = await import("./site.server");
      siteUrl = `/s/${await site.ensureSlug(context.userId, started.book.shop)}`;
    }
    return {
      siteUrl,
      book: started.book,
      updatedAt: started.updatedAt,
      imported: started.imported,
      mailReady: server.mailReady(),
      textReady: server.textReady(),
      from: await server.fromStatus(started.book),
      notes: await server.ownerNotes(context.userId),
      access,
      stripeReady,
    };
  });

export const saveMyBook = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ book: z.unknown() }))
  .handler(async ({ context, data }) => {
    const { saveBook, fromStatus } = await import("./book.server");
    const saved = await saveBook(context.userId, data.book);
    let siteUrl: string | null = null;
    if (!saved.book.sample) {
      const site = await import("./site.server");
      siteUrl = `/s/${await site.ensureSlug(context.userId, saved.book.shop)}`;
    }
    return { updatedAt: saved.updatedAt, from: await fromStatus(saved.book), siteUrl };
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
    const { sendOwnerList, ownerNotes } = await import("./book.server");
    const r = await sendOwnerList(context.userId, "asked");
    return { sent: r.sent, reason: r.reason, notes: await ownerNotes(context.userId) };
  });

/** Make (or reuse) the pay-page link for one of the owner's jobs. */
export const payLinkFor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ invoiceId: z.string().min(1).max(200) }))
  .handler(async ({ context, data }) => {
    const { ensurePayToken, payPageUrl, accessFor } = await import("./book.server");
    if ((await accessFor(context.userId)).state === "locked") throw new Error("Your book is closed until the plan starts.");
    const token = await ensurePayToken(context.userId, data.invoiceId);
    return { url: token ? payPageUrl(token) : null, token };
  });

/** Public: the customer's pay page. Only this one job, never the rest of the book. */
export const getPayPage = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(1).max(100) }))
  .handler(async ({ data }) => {
    const { publicInvoice } = await import("./book.server");
    return publicInvoice(data.token);
  });

/** Public: the customer says they paid. Records it and tells the owner; never marks paid by itself. */
export const sayIPaid = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(1).max(100), method: z.enum(["card", "venmo", "zelle"]) }))
  .handler(async ({ data }) => {
    const { claimPaid } = await import("./book.server");
    return claimPaid(data.token, data.method);
  });

import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Check a Stripe-Signature header against the raw body (no Stripe secret key needed). */
function verify(payload: string, header: string | null, secret: string) {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || sigs.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const a = Buffer.from(expected);
  return sigs.some((s) => {
    const b = Buffer.from(s);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

type StripeObject = {
  id?: string;
  object?: string;
  client_reference_id?: string | null;
  subscription?: string | null;
  customer?: string | null;
  status?: string;
  payment_status?: string;
  mode?: string;
};

/** Stripe webhook: the only way a plan becomes active. */
export const Route = createFileRoute("/api/stripe")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
        if (!secret) return new Response("Stripe is not set up", { status: 503 });
        const payload = await request.text();
        if (!verify(payload, request.headers.get("stripe-signature"), secret)) {
          return new Response("Bad signature", { status: 400 });
        }
        const event = JSON.parse(payload) as { type: string; data: { object: StripeObject } };
        const obj = event.data.object;
        const { recordSubscription } = await import("@/lib/book.server");
        if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
          if (obj.mode === "subscription" && obj.subscription && obj.client_reference_id) {
            const paid = obj.payment_status === "paid" || obj.payment_status === "no_payment_required";
            await recordSubscription({
              userId: obj.client_reference_id,
              subscriptionId: obj.subscription,
              customerId: obj.customer ?? null,
              status: paid ? "active" : "incomplete",
            });
          }
        } else if (
          event.type === "customer.subscription.updated" ||
          event.type === "customer.subscription.deleted" ||
          event.type === "customer.subscription.created"
        ) {
          if (obj.id && obj.status) {
            await recordSubscription({ subscriptionId: obj.id, status: event.type.endsWith("deleted") ? "canceled" : obj.status });
          }
        }
        return Response.json({ received: true });
      },
    },
  },
});

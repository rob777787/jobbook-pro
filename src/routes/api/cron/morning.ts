import { createFileRoute } from "@tanstack/react-router";

/**
 * Hourly run: the morning list to each owner, then automatic reminders
 * to customers whose jobs reached 7, 14 or 30 days past due. Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; anything else is refused.
 */
export const Route = createFileRoute("/api/cron/morning")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.CRON_SECRET?.trim();
        if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
          return new Response("Not allowed", { status: 401 });
        }
        const { runChases, runMorningLists } = await import("@/lib/book.server");
        const morning = await runMorningLists();
        const chase = await runChases();
        return Response.json({ ...morning, chase });
      },
    },
  },
});

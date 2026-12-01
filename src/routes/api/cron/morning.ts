import { createFileRoute } from "@tanstack/react-router";

/**
 * Morning list to each owner (Vercel Cron, once a day). Vercel sends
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
        const { runMorningLists } = await import("@/lib/book.server");
        const result = await runMorningLists();
        return Response.json(result);
      },
    },
  },
});

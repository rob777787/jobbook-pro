import { createFileRoute } from "@tanstack/react-router";

/** Public photo for a business's page. Only photos the owner chose to show. */
export const Route = createFileRoute("/api/photo/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(params.id)) return new Response("Not found", { status: 404 });
        const { publicPhoto } = await import("@/lib/site.server");
        const data = await publicPhoto(params.id);
        if (!data) return new Response("Not found", { status: 404 });
        return new Response(new Uint8Array(data), {
          headers: {
            "content-type": "image/jpeg",
            "cache-control": "public, max-age=300",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});

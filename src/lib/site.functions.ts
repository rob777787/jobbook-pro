import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "./auth/middleware";

const kind = z.enum(["before", "after"]);

export const listMyPhotos = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const { myPhotos } = await import("./site.server");
    return myPhotos(context.userId);
  });

export const uploadPhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    z.object({
      invoiceId: z.string().min(1).max(200),
      kind,
      data: z.string().min(10).max(2_200_000),
      thumb: z.string().min(10).max(220_000),
    }),
  )
  .handler(async ({ context, data }) => {
    const { accessFor } = await import("./book.server");
    if ((await accessFor(context.userId)).state === "locked") throw new Error("Your book is closed until the plan starts.");
    const { addPhoto } = await import("./site.server");
    return addPhoto(context.userId, data);
  });

export const deletePhoto = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.string().min(1).max(200) }))
  .handler(async ({ context, data }) => {
    const { removePhoto } = await import("./site.server");
    return removePhoto(context.userId, data.id);
  });

export const showJobPhotos = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ invoiceId: z.string().min(1).max(200), show: z.boolean() }))
  .handler(async ({ context, data }) => {
    const { setJobPhotosPublic } = await import("./site.server");
    return setJobPhotosPublic(context.userId, data.invoiceId, data.show);
  });

/** Public: one business's page. Company info and the work they chose to show. */
export const getSite = createServerFn({ method: "GET" })
  .validator(z.object({ slug: z.string().min(1).max(60) }))
  .handler(async ({ data }) => {
    const { publicSite } = await import("./site.server");
    return publicSite(data.slug);
  });

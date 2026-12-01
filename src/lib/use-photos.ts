import { useCallback, useEffect, useState } from "react";
import {
  askForReviewByEmail,
  deletePhoto,
  listMyPhotos,
  listMyReviews,
  reviewLink,
  showJobPhotos,
  showReview,
  uploadPhoto,
} from "@/lib/site.functions";
import type { MyPhoto, MyReview, PhotoKind } from "@/lib/site.server";

/** Shrink a phone photo to a JPEG at most `max` px on its long side. Returns base64 without the data: prefix. */
async function shrink(file: File, max: number, quality: number): Promise<string> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This phone can't resize photos.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const url = canvas.toDataURL("image/jpeg", quality);
  return url.slice(url.indexOf(",") + 1);
}

export function usePhotos(userId: string | null, beforeWrite: () => Promise<void>) {
  const [photos, setPhotos] = useState<MyPhoto[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    listMyPhotos()
      .then(setPhotos)
      .catch(() => undefined);
  }, [userId]);

  const add = useCallback(
    async (invoiceId: string, kind: PhotoKind, files: FileList | File[]) => {
      setBusy(invoiceId);
      try {
        await beforeWrite();
        for (const file of Array.from(files).slice(0, 6)) {
          const data = await shrink(file, 1600, 0.82);
          const thumb = await shrink(file, 360, 0.7);
          setPhotos(await uploadPhoto({ data: { invoiceId, kind, data, thumb } }));
        }
      } finally {
        setBusy(null);
      }
    },
    [beforeWrite],
  );

  const remove = useCallback(async (id: string) => {
    setPhotos(await deletePhoto({ data: { id } }));
  }, []);

  const show = useCallback(async (invoiceId: string, on: boolean) => {
    setPhotos(await showJobPhotos({ data: { invoiceId, show: on } }));
  }, []);

  return { photos, busy, add, remove, show };
}

export function useReviews(userId: string | null, beforeWrite: () => Promise<void>) {
  const [reviews, setReviews] = useState<MyReview[]>([]);

  const refresh = useCallback(() => {
    if (!userId) return;
    listMyReviews()
      .then(setReviews)
      .catch(() => undefined);
  }, [userId]);

  useEffect(() => {
    refresh();
    if (!userId) return;
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [userId, refresh]);

  const link = useCallback(
    async (invoiceId: string) => {
      await beforeWrite();
      return (await reviewLink({ data: { invoiceId } })).url;
    },
    [beforeWrite],
  );

  const email = useCallback(
    async (invoiceId: string) => {
      await beforeWrite();
      return askForReviewByEmail({ data: { invoiceId } });
    },
    [beforeWrite],
  );

  const show = useCallback(async (id: string, on: boolean) => {
    setReviews(await showReview({ data: { id, show: on } }));
  }, []);

  return { reviews, link, email, show };
}

import { idSchema, MAX_SCENES, reelAttributesSchema } from "@/app/lib/reels/schema";
import { apiJson, checkDb, notFound, reelAdmin, reelDownloadUrl, withReelUser } from "@/app/lib/reels/server";
import { REEL_MEDIA_BUCKET, reelReferenceFramePath } from "@/app/lib/reels/types";

export function GET(request: Request, { params }: { params: Promise<{ id: string; sceneId: string }> }) {
  return withReelUser(request, async ({ db, userId }) => {
    const { id, sceneId } = await params;
    const index = Number(sceneId);
    if (!idSchema.safeParse(id).success || !/^[1-9]\d?$/.test(sceneId) || index > MAX_SCENES) notFound();
    const { data, error } = await db.from("reel_templates").select("attributes").eq("id", id)
      .eq("owner_id", userId).eq("status", "ready").maybeSingle();
    checkDb(error);
    const parsed = reelAttributesSchema.safeParse(data?.attributes);
    if (!parsed.success || !parsed.data.scenes.find((scene) => scene.id === index)?.referenceFrame) notFound();
    const result = await reelAdmin().storage.from(REEL_MEDIA_BUCKET).createSignedUrl(reelReferenceFramePath(userId, id, index), 180);
    if (result.error || !result.data) notFound();
    return apiJson({ url: reelDownloadUrl(result.data.signedUrl) });
  });
}

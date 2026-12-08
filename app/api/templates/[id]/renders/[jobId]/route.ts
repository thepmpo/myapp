import { idSchema } from "@/app/lib/reels/schema";
import { ApiError, apiJson, checkDb, notFound, reelAdmin, reelDownloadUrl, renderColumns, withReelUser } from "@/app/lib/reels/server";
import { REEL_MEDIA_BUCKET } from "@/app/lib/reels/types";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; jobId: string }> }) {
  return withReelUser(request, async ({ db, userId }) => {
    const { id, jobId } = await params;
    if (!idSchema.safeParse(id).success || !idSchema.safeParse(jobId).success) notFound();
    const { data, error } = await db.from("render_jobs").select(`${renderColumns},output_path`)
      .eq("id", jobId).eq("template_id", id).eq("owner_id", userId).maybeSingle();
    checkDb(error);
    if (!data) notFound();
    const { output_path: path, ...render } = data;
    if (render.status !== "ready") return apiJson({ render });
    if (path !== `${userId}/outputs/${jobId}.mp4`) throw new ApiError(500, "invalid_output", "영상 파일 위치를 확인하지 못했어요.");
    const result = await reelAdmin().storage.from(REEL_MEDIA_BUCKET).createSignedUrl(path, 600, { download: "thepmpo-reel.mp4" });
    if (result.error || !result.data) throw new ApiError(503, "download_unavailable", "다운로드 주소를 만들지 못했어요.");
    return apiJson({ render: { ...render, downloadUrl: reelDownloadUrl(result.data.signedUrl) } });
  });
}

import { z } from "zod";
import { idSchema } from "@/app/lib/reels/schema";
import { reelPostAttachment } from "@/app/lib/reels/post-media";
import { ApiError, apiJson, checkDb, notFound, readJson, reelAdmin, withReelUser } from "@/app/lib/reels/server";

export const maxDuration = 60;
const postSchema = z.strictObject({ title: z.string().trim().min(1).max(180), content: z.string().trim().max(5000) });

export function POST(request: Request, { params }: { params: Promise<{ id: string; jobId: string }> }) {
  return withReelUser(request, async ({ db, siteDb, userId, email }) => {
    const { id, jobId } = await params;
    if (!idSchema.safeParse(id).success || !idSchema.safeParse(jobId).success) notFound();
    const { title, content } = await readJson(request, postSchema);
    const { data: render, error: renderError } = await db.from("render_jobs").select("status,output_path")
      .eq("id", jobId).eq("template_id", id).eq("owner_id", userId).maybeSingle();
    checkDb(renderError);
    if (!render) notFound();
    if (render.status !== "ready" || render.output_path !== `${userId}/outputs/${jobId}.mp4`) {
      throw new ApiError(409, "render_not_ready", "영상이 완성된 뒤에 게시글로 올릴 수 있어요.");
    }
    const admin = reelAdmin();
    const attachment = reelPostAttachment(jobId);
    const claim = await admin.rpc("claim_reel_publication", { p_owner: userId, p_job: jobId });
    checkDb(claim.error);
    try {
      const existing = await siteDb.from("posts").select("id").eq("user_id", userId).eq("image_url", attachment)
        .order("id").limit(1).maybeSingle();
      checkDb(existing.error);
      if (existing.data) return apiJson({ post: existing.data });
      if (!claim.data) throw new ApiError(409, "publishing", "게시글을 등록하는 중이에요. 잠시 후 다시 확인해 주세요.");

      const result = await siteDb.from("posts").insert({
        title, content: content || null, author: email, user_id: userId, is_question: false, image_url: attachment,
      }).select("id").single();
      if (result.error?.code === "P0001") throw new ApiError(400, "post_rejected", result.error.message);
      checkDb(result.error);
      return apiJson({ post: result.data }, 201);
    } finally {
      if (claim.data) await admin.rpc("release_reel_publication", { p_owner: userId, p_job: jobId, p_token: claim.data });
    }
  });
}

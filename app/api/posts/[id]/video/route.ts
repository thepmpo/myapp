import { reelPostJobId } from "@/app/lib/reels/post-media";
import { apiJson, reelAdmin, reelDownloadUrl, reelPublicSite } from "@/app/lib/reels/server";
import { REEL_MEDIA_BUCKET } from "@/app/lib/reels/types";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9]\d{0,14}$/.test(id)) return apiJson(null, 404);
  try {
    const { data: post } = await reelPublicSite().from("posts").select("user_id,image_url")
      .eq("id", id).eq("is_hidden", false).maybeSingle();
    const jobId = reelPostJobId(post?.image_url);
    if (!jobId || !post || post.user_id !== process.env.REEL_OWNER_USER_ID) return apiJson(null, 404);

    const file = await reelAdmin().storage.from(REEL_MEDIA_BUCKET).createSignedUrl(`${post.user_id}/outputs/${jobId}.mp4`, 90);
    if (file.error || !file.data) return apiJson(null, 404);
    return new Response(null, { status: 302, headers: { Location: reelDownloadUrl(file.data.signedUrl), "Cache-Control": "no-store" } });
  } catch {
    return apiJson(null, 503);
  }
}

import { analyzeRequestSchema, normalizeReelUrl } from "@/app/lib/reels/schema";
import { ApiError, apiJson, checkDb, readJson, reelAdmin, templateColumns, withReelUser } from "@/app/lib/reels/server";

export async function POST(request: Request) {
  return withReelUser(request, async ({ userId }) => {
    const input = await readJson(request, analyzeRequestSchema);
    const reel = normalizeReelUrl(input.url);
    if (!reel) throw new ApiError(400, "invalid_reel_url", "인스타그램 릴스 주소를 넣어주세요.");
    const { data, error } = await reelAdmin().rpc("enqueue_reel_analysis", {
      p_owner: userId,
      p_source_id: reel.id,
      p_url: reel.url,
    }).select(templateColumns).single();
    checkDb(error);
    return apiJson({ template: data }, data?.status === "ready" || data?.status === "failed" ? 200 : 202);
  });
}

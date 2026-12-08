import { analyzeRequestSchema, MAX_ASSET_BYTES, normalizeReelUrl, ownsSource } from "@/app/lib/reels/schema";
import { ApiError, apiJson, checkDb, readJson, reelAdmin, templateColumns, withReelUser } from "@/app/lib/reels/server";
import { REEL_MEDIA_BUCKET } from "@/app/lib/reels/types";
import { reelError } from "@/app/lib/reels/errors";

export async function POST(request: Request) {
  return withReelUser(request, async ({ userId }) => {
    const input = await readJson(request, analyzeRequestSchema);
    const admin = reelAdmin();
    let queued;
    if ("sourcePath" in input) {
      if (!ownsSource(userId, input.sourcePath)) throw new ApiError(400, "invalid_source_upload", reelError("invalid_source_upload"));
      const { data: stored } = await admin.storage.from(REEL_MEDIA_BUCKET).info(input.sourcePath);
      if (!stored || (stored.size !== undefined && (stored.size < 1 || stored.size > MAX_ASSET_BYTES))) {
        throw new ApiError(400, "invalid_source_upload", reelError("invalid_source_upload"));
      }
      queued = admin.rpc("enqueue_reel_upload_analysis", { p_owner: userId, p_path: input.sourcePath });
    } else {
      const reel = normalizeReelUrl(input.url);
      if (!reel) throw new ApiError(400, "invalid_reel_url", "인스타그램 릴스 주소를 넣어주세요.");
      queued = admin.rpc("enqueue_reel_analysis", { p_owner: userId, p_source_id: reel.id, p_url: reel.url });
    }
    const { data, error } = await queued.select(templateColumns).single();
    checkDb(error);
    return apiJson({ template: data }, data?.status === "ready" || data?.status === "failed" ? 200 : 202);
  });
}

import { randomUUID } from "node:crypto";
import { assetRequestSchema, assetTypes } from "@/app/lib/reels/schema";
import { ApiError, apiJson, checkDb, readJson, reelAdmin, withReelUser } from "@/app/lib/reels/server";
import { REEL_MEDIA_BUCKET } from "@/app/lib/reels/types";

export async function POST(request: Request) {
  return withReelUser(request, async ({ userId }) => {
    const { contentType, purpose } = await readJson(request, assetRequestSchema);
    const directory = purpose === "source" ? "inputs/sources" : "inputs";
    const path = `${userId}/${directory}/${randomUUID()}.${assetTypes[contentType]}`;
    const admin = reelAdmin();
    const { error: reservationError } = await admin.rpc("reserve_reel_upload", { p_owner: userId, p_path: path });
    checkDb(reservationError);
    const { data, error } = await admin.storage.from(REEL_MEDIA_BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new ApiError(503, "upload_unavailable", "파일을 올릴 자리를 만들지 못했어요.");
    return apiJson({ asset: { path, token: data.token } }, 201);
  });
}

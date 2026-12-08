import { apiJson, checkDb, withReelUser } from "@/app/lib/reels/server";

export async function GET(request: Request) {
  return withReelUser(request, async ({ db, userId }) => {
    const { data, error } = await db.from("reel_templates")
      .select("id,source_url,status,error_code,created_at,updated_at")
      .eq("owner_id", userId).order("created_at", { ascending: false }).limit(24);
    checkDb(error);
    return apiJson({ templates: data });
  });
}

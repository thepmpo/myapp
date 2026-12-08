import { idSchema } from "@/app/lib/reels/schema";
import { apiJson, checkDb, notFound, templateColumns, withReelUser } from "@/app/lib/reels/server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withReelUser(request, async ({ db, userId }) => {
    const { id } = await params;
    if (!idSchema.safeParse(id).success) notFound();
    const { data, error } = await db.from("reel_templates").select(templateColumns)
      .eq("id", id).eq("owner_id", userId).maybeSingle();
    checkDb(error);
    if (!data) notFound();
    return apiJson({ template: data });
  });
}

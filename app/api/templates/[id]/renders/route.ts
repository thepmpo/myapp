import { createHash } from "node:crypto";
import { idSchema, makeRenderSpec, reelAttributesSchema, renderRequestSchema } from "@/app/lib/reels/schema";
import { ApiError, apiJson, checkDb, notFound, readJson, reelAdmin, renderColumns, withReelUser } from "@/app/lib/reels/server";

type Params = { params: Promise<{ id: string }> };
export const maxDuration = 30;

export async function POST(request: Request, { params }: Params) {
  return withReelUser(request, async ({ db, userId }) => {
    const { id } = await params;
    if (!idSchema.safeParse(id).success) notFound();
    const input = await readJson(request, renderRequestSchema);
    const { data: template, error } = await db.from("reel_templates").select("status,attributes")
      .eq("id", id).eq("owner_id", userId).maybeSingle();
    checkDb(error);
    if (!template) notFound();
    if (template.status !== "ready") throw new ApiError(409, "template_not_ready", "장면 정리가 끝난 뒤 만들 수 있어요.");
    const attributes = reelAttributesSchema.parse(template.attributes);
    const spec = makeRenderSpec(attributes, input, userId);
    if (!spec) throw new ApiError(400, "invalid_scene", "장면 번호와 올린 파일을 확인해 주세요.");
    const hash = createHash("sha256").update(JSON.stringify(spec)).digest("hex");
    const { data, error: jobError } = await reelAdmin().rpc("enqueue_reel_render", {
      p_owner: userId,
      p_template: id,
      p_hash: hash,
      p_input: spec,
    }).select(renderColumns).single();
    checkDb(jobError);
    return apiJson({ render: data }, data?.status === "ready" || data?.status === "failed" ? 200 : 202);
  });
}

export async function GET(request: Request, { params }: Params) {
  return withReelUser(request, async ({ db, userId }) => {
    const { id } = await params;
    if (!idSchema.safeParse(id).success) notFound();
    const { data, error } = await db.from("render_jobs").select(renderColumns)
      .eq("template_id", id).eq("owner_id", userId).order("created_at", { ascending: false }).limit(12);
    checkDb(error);
    return apiJson({ renders: data });
  });
}

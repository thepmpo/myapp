import { z } from "zod";
import { analyzeRequestSchema, reelAttributesSchema, renderRequestSchema } from "@/app/lib/reels/schema";
import { apiJson, withReelUser } from "@/app/lib/reels/server";

export function GET(request: Request) {
  return withReelUser(request, async () => apiJson({
    version: 1,
    analysisRequest: z.toJSONSchema(analyzeRequestSchema),
    attributes: z.toJSONSchema(reelAttributesSchema),
    renderRequest: z.toJSONSchema(renderRequestSchema),
  }));
}

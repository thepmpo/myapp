import { apiJson, withReelUser } from "@/app/lib/reels/server";

export function GET(request: Request) {
  return withReelUser(request, async () => apiJson({ allowed: true }));
}

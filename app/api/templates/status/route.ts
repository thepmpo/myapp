import { statusFunction } from "@/app/lib/reels/bridge";
import { apiJson, checkDb, reelAdmin, withReelUser } from "@/app/lib/reels/server";

export function GET(request: Request) {
  return withReelUser(request, async ({ userId }) => {
    const { data, error } = await reelAdmin().rpc(statusFunction, { p_owner: userId });
    checkDb(error);
    return apiJson(data);
  });
}

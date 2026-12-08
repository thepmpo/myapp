import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { SupabaseClient } from "@supabase/supabase-js";

export const REEL_BRIDGE_BUCKET = "reel-worker-requests";
export const readTables = new Set(["reel_templates", "render_jobs"]);
export const writeFunctions = new Set(["enqueue_reel_analysis", "enqueue_reel_upload_analysis", "enqueue_reel_render", "reserve_reel_upload", "claim_reel_publication", "release_reel_publication"]);
export const statusFunction = "get_reel_studio_status";

export type BridgeRequest = { method: "GET" | "POST"; route: string; search: string; owner: string; headers: Record<string, string>; body: string | null };
export type BridgeReply = { status: number; body: string; headers: Record<string, string> };

export function reelBridgeFetch(storage: SupabaseClient["storage"], verifiedOwner?: string): typeof fetch {
  const channel = storage.from(REEL_BRIDGE_BUCKET);
  return async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (!url.pathname.startsWith("/rest/v1/")) return fetch(input, init);
    const route = url.pathname.slice("/rest/v1/".length);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : null;
    const outgoing: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      if (["accept", "content-type", "prefer"].includes(name)) outgoing[name] = value;
    });
    const unavailable = () => Response.json({ code: "reel_worker_unavailable" }, { status: 503 });
    const requestPath = `${Date.now()}-${randomUUID()}.json`;
    try {
      const owner = verifiedOwner ?? (body ? JSON.parse(body).p_owner : null);
      if (typeof owner !== "string" || (method !== "GET" && method !== "POST")) return unavailable();
      const envelope: BridgeRequest = { method, route, search: url.search, owner, headers: outgoing, body };
      const queued = await channel.upload(`requests/${requestPath}`, JSON.stringify(envelope), { contentType: "application/json" });
      if (queued.error) return unavailable();
      const end = Date.now() + 10_000;
      while (Date.now() < end) {
        const { data } = await channel.download(`replies/${requestPath}`);
        if (data) {
          const answer = JSON.parse(await data.text()) as BridgeReply;
          await channel.remove([`replies/${requestPath}`]);
          return new Response(answer.body || null, { status: answer.status, headers: answer.headers });
        }
        await pause(550);
      }
    } catch {
      return unavailable();
    }
    return unavailable();
  };
}

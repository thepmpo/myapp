import { createHmac } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { REEL_BRIDGE_BUCKET, readTables, statusFunction, writeFunctions, type BridgeRequest, type BridgeReply } from "../../app/lib/reels/bridge";
import { idSchema } from "../../app/lib/reels/schema";

function need(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const rest = new URL(need("REEL_BRIDGE_REST_ORIGIN"));
const service = need("SUPABASE_SERVICE_ROLE_KEY");
const signer = need("REEL_BRIDGE_JWT_SECRET");
const channel = createClient(need("REEL_STORAGE_URL"), need("REEL_STORAGE_SERVICE_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
}).storage.from(REEL_BRIDGE_BUCKET);
const filePattern = /^(\d{13})-[a-f0-9-]{36}\.json$/;
const rejected = (status: number): BridgeReply => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "reel_worker_unavailable" }) });

function userToken(sub: string) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ sub, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 60 })).toString("base64url");
  const unsigned = `${header}.${claims}`;
  return `${unsigned}.${createHmac("sha256", signer).update(unsigned).digest("base64url")}`;
}

async function execute(task: BridgeRequest): Promise<BridgeReply> {
  if (!idSchema.safeParse(task.owner).success || typeof task.search !== "string" ||
      (task.search && !task.search.startsWith("?"))) return rejected(400);
  const owner = process.env.REEL_OWNER_USER_ID;
  if (owner && task.owner !== owner) {
    return { status: 403, headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "forbidden" }) };
  }
  const isRead = task.method === "GET" && readTables.has(task.route);
  const rpc = typeof task.route === "string" && task.route.startsWith("rpc/") ? task.route.slice(4) : "";
  const isWrite = task.method === "POST" && writeFunctions.has(rpc);
  const isStatus = task.method === "POST" && rpc === statusFunction;
  if (!isRead && !isWrite && !isStatus) return rejected(400);
  if (!isRead && (!task.body || JSON.parse(task.body).p_owner !== task.owner)) return rejected(400);
  if (isWrite) {
    const bound = await fetch(new URL("/rpc/bind_reel_owner", rest), {
      method: "POST",
      headers: { Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_owner: task.owner }),
      signal: AbortSignal.timeout(3000),
    });
    if (!bound.ok) return rejected(503);
  }
  const headers = new Headers({ Authorization: `Bearer ${isRead ? userToken(task.owner) : service}` });
  for (const field of ["accept", "content-type", "prefer"]) if (task.headers[field]) headers.set(field, task.headers[field]);
  const url = new URL(`/${task.route}`, rest);
  url.search = task.search;
  const result = await fetch(url, { method: task.method, body: isRead ? undefined : task.body, headers, signal: AbortSignal.timeout(4000) });
  const replyHeaders: Record<string, string> = {};
  for (const field of ["content-type", "content-range"]) {
    const value = result.headers.get(field);
    if (value) replyHeaders[field] = value;
  }
  return { status: result.status, body: await result.text(), headers: replyHeaders };
}

async function run() {
  let nextCleanup = 0;
  for (;;) {
    try {
      const { data, error } = await channel.list("requests", { limit: 40, sortBy: { column: "name", order: "asc" } });
      if (error) throw error;
      for (const item of data ?? []) {
        const time = Number(filePattern.exec(item.name)?.[1]);
        if (!time) continue;
        const path = `requests/${item.name}`;
        if (Date.now() - time < 24_000) {
          const { data: job } = await channel.download(path);
          if (!job) continue;
          let reply: BridgeReply;
          try { reply = await execute(JSON.parse(await job.text())); }
          catch { reply = rejected(503); }
          const saved = await channel.upload(`replies/${item.name}`, JSON.stringify(reply), { contentType: "application/json", upsert: true });
          if (saved.error) continue;
        }
        await channel.remove([path]);
      }
      if (Date.now() >= nextCleanup) {
        nextCleanup = Date.now() + 60_000;
        const { data: replies } = await channel.list("replies", { limit: 100, sortBy: { column: "name", order: "asc" } });
        const expired = replies?.filter(({ name }) => Date.now() - Number(filePattern.exec(name)?.[1]) > 120_000).map(({ name }) => `replies/${name}`);
        if (expired?.length) await channel.remove(expired);
      }
    } catch {
      console.error("Reel bridge storage unavailable");
      await pause(2000);
    }
    await pause(1250);
  }
}

void run();

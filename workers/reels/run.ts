import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { idSchema, MAX_ASSET_BYTES, ownsAsset, ownsSource, renderSpecSchema, type ReelAttributes } from "../../app/lib/reels/schema";
import { REEL_MEDIA_BUCKET, reelReferenceFramePath } from "../../app/lib/reels/types";
import { downloadReel, prepareReference, ReelWorkError } from "./media";
import { renderReel } from "./render";
import { analyzeFrames } from "./vision";

function need(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const renderOnly = process.argv.includes("--render-only");
const analysisOnly = process.argv.includes("--analysis-only");
if (renderOnly && analysisOnly) throw new Error("Choose only one reel job kind");
const once = process.argv.includes("--once");
function visionConfig() {
  if (renderOnly) return null;
  if (process.env.REEL_LLAMA_URL) {
    const base = new URL(process.env.REEL_LLAMA_URL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
      throw new Error("REEL_LLAMA_URL must be an HTTP server origin");
    }
    return { endpoint: new URL("/v1/chat/completions", base), model: process.env.REEL_LLAMA_MODEL || "reel-vision" };
  }
  return { apiKey: need("OPENAI_API_KEY"), model: process.env.REEL_OPENAI_MODEL || "gpt-4.1-mini" };
}
const vision = visionConfig();
const db = createClient(need("NEXT_PUBLIC_SUPABASE_URL"), need("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
});
const storageClient = process.env.REEL_STORAGE_URL
  ? createClient(process.env.REEL_STORAGE_URL, need("REEL_STORAGE_SERVICE_KEY"), { auth: { persistSession: false } })
  : db;
const storage = storageClient.storage.from(REEL_MEDIA_BUCKET);
let stopped = false;
const wait = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => { stopped = true; wait.abort(); });
}

type Job = { id: string; owner_id: string; claim_token: string; source_url?: string | null; source_upload_path?: string | null; input?: unknown };
type State = "analysis" | "render";

async function rpc(name: string, params: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, params);
  if (error) throw new Error(`${name} failed (${error.code ?? "unknown"})`);
  return data;
}

async function analyze(job: Job, dir: string) {
  if (!vision) throw new ReelWorkError("model_failed");
  let file: string;
  if (job.source_upload_path) {
    if (!ownsSource(job.owner_id, job.source_upload_path)) throw new ReelWorkError("invalid_source_upload");
    const { data, error } = await storage.download(job.source_upload_path, {}, { signal: AbortSignal.timeout(45_000) });
    if (error || !data || !data.size || data.size > MAX_ASSET_BYTES) throw new ReelWorkError("invalid_source_upload");
    file = join(dir, "original.mp4");
    await writeFile(file, new Uint8Array(await data.arrayBuffer()), { mode: 0o600, flag: "wx" });
  } else {
    if (!job.source_url) throw new ReelWorkError("download_failed");
    file = await downloadReel(job.source_url, dir);
  }
  const prepared = await prepareReference(file, dir);
  // This database flag is set before the network request. Ambiguous failures
  // never lead to an automatic second provider request for the same template.
  const started = await rpc("start_reel_model_call", { p_id: job.id, p_claim: job.claim_token });
  if (!started) throw new ReelWorkError("worker_timeout");
  const result = await analyzeFrames(prepared, vision);
  result.scenes = await Promise.all(result.scenes.map(async (scene, index) => {
    const image = prepared.frames[index][0].split(",", 2)[1];
    const stored = await storage.upload(reelReferenceFramePath(job.owner_id, job.id, scene.id), Buffer.from(image, "base64"), {
      contentType: "image/jpeg", upsert: true,
    });
    return { ...scene, referenceFrame: !stored.error };
  }));
  return result;
}

async function render(job: Job, dir: string) {
  const spec = renderSpecSchema.parse(job.input);
  const output = await renderReel(spec, dir, async (path) => {
    if (!ownsAsset(job.owner_id, path)) throw new ReelWorkError("invalid_asset");
    const downloaded = await storage.download(path);
    if (!downloaded.data || downloaded.error || downloaded.data.size > MAX_ASSET_BYTES) {
      throw new ReelWorkError("invalid_asset");
    }
    const file = join(dir, path.split("/").pop()!);
    await writeFile(file, new Uint8Array(await downloaded.data.arrayBuffer()), { flag: "wx", mode: 0o600 });
    return file;
  });
  const path = `${job.owner_id}/outputs/${job.id}.mp4`;
  const result = await storage.upload(path, await readFile(output), { contentType: "video/mp4", upsert: false });
  if (result.error) throw new ReelWorkError("render_failed");
  return path;
}

async function processJob(kind: State, job: Job) {
  const dir = await mkdtemp(join(tmpdir(), "pmpo-reel-"));
  const identity = { p_id: job.id, p_claim: job.claim_token };
  const resultField = kind === "analysis" ? "p_attributes" : "p_path";
  const finish = kind === "analysis" ? "finish_reel_analysis" : "finish_reel_render";
  try {
    let result: unknown;
    try {
      result = kind === "analysis" ? await analyze(job, dir) : await render(job, dir);
    } catch (error) {
      const code = error instanceof ReelWorkError ? error.code : kind === "analysis" ? "invalid_video" : "render_failed";
      await rpc(finish, { ...identity, [resultField]: null, p_error: code });
      console.error(`[${kind} ${job.id}] ${code}`);
      return;
    }
    // Never report failure after a possibly successful database commit.
    const finished = await rpc(finish, { ...identity, [resultField]: result, p_error: null });
    if (finished !== true && kind === "render" && typeof result === "string") {
      await storage.remove([result]);
    }
    if (finished !== true && kind === "analysis") {
      const paths = (result as ReelAttributes).scenes.filter((scene) => scene.referenceFrame)
        .map((scene) => reelReferenceFramePath(job.owner_id, job.id, scene.id));
      if (paths.length) await storage.remove(paths);
    }
    console.log(`[${kind} ${job.id}] ${finished ? "ready" : "lease expired"}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function startHeartbeat(kinds: State[]) {
  let inFlight = false;
  async function ping() {
    if (inFlight) return;
    inFlight = true;
    try {
      const { error } = await db.rpc("record_reel_worker_ping", { p_kinds: kinds }).abortSignal(AbortSignal.timeout(5000));
      if (error) console.error(`Reel heartbeat failed (${error.code || "unknown"})`);
    } catch {
      console.error("Reel heartbeat could not reach the database");
    } finally {
      inFlight = false;
    }
  }
  void ping();
  return setInterval(() => void ping(), 15_000).unref();
}

async function run(kinds: State[]) {
  do {
    let claimed = false;
    for (const kind of kinds) {
      if (stopped) break;
      try {
        const job = await rpc("claim_reel_job", { p_kind: kind }) as Job | null;
        if (!job) continue;
        claimed = true;
        if (![job.id, job.owner_id, job.claim_token].every((id) => idSchema.safeParse(id).success)) {
          throw new Error("Queue returned an invalid identity");
        }
        await processJob(kind, job);
      } catch (error) {
        console.error(error instanceof Error ? error.name + ": " + error.message : "Reel worker failed");
        if (once) process.exitCode = 1;
      }
    }
    if (!once && !stopped && !claimed) await sleep(3000, undefined, { signal: wait.signal }).catch(() => {});
  } while (!once && !stopped);
}
const kinds: State[] = renderOnly ? ["render"] : analysisOnly ? ["analysis"] : ["analysis", "render"];
const heartbeat = once ? undefined : startHeartbeat(kinds);
void run(kinds).finally(() => clearInterval(heartbeat));

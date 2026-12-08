import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import { reelError } from "./errors";
import { reelBridgeFetch } from "./bridge";

export const templateColumns = "id,source_url,status,attributes,error_code,created_at,updated_at";
export const renderColumns = "id,template_id,status,error_code,created_at,updated_at";
const authOptions = { persistSession: false, autoRefreshToken: false };

function reelServerUrl() {
  return process.env.REEL_SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

export function reelDownloadUrl(signedUrl: string) {
  const internal = process.env.REEL_SUPABASE_INTERNAL_URL;
  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!internal || !publicUrl) return signedUrl;
  const url = new URL(signedUrl);
  if (url.origin !== new URL(internal).origin || !url.pathname.startsWith("/storage/v1/")) {
    throw new ApiError(503, "download_unavailable", "다운로드 주소를 만들지 못했어요.");
  }
  return `${publicUrl.replace(/\/$/, "")}${url.pathname}${url.search}`;
}

export function reelAdmin() {
  const url = reelServerUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ApiError(503, "not_configured", "영상 기능의 서버 설정이 필요해요.");
  const admin = createClient(url, key, { auth: authOptions });
  if (process.env.REEL_CLOUD_WORKER !== "1") return admin;
  return createClient(url, key, { auth: authOptions, global: { fetch: reelBridgeFetch(admin.storage) } });
}

export function reelPublicSite() {
  const url = reelServerUrl();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new ApiError(503, "not_configured", "영상 기능의 서버 설정이 필요해요.");
  return createClient(url, key, { auth: authOptions });
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export function apiJson(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function withReelUser(
  request: Request,
  handler: (context: { userId: string; email: string; db: SupabaseClient; siteDb: SupabaseClient }) => Promise<Response>,
) {
  try {
    const token = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9._-]+)$/i)?.[1];
    if (!token) throw new ApiError(401, "unauthorized", "먼저 로그인해 주세요.");
    const url = reelServerUrl();
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new ApiError(503, "not_configured", "영상 기능의 서버 설정이 필요해요.");
    const db = createClient(url, key, {
      auth: authOptions,
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) throw new ApiError(401, "unauthorized", "다시 로그인해 주세요.");
    const userId = data.user.id;
    if (userId !== process.env.REEL_OWNER_USER_ID) throw new ApiError(403, "forbidden", "릴스는 운영자 계정으로만 만들 수 있어요.");
    const { data: profile } = await db.from("profiles").select("is_admin").eq("id", userId).maybeSingle();
    if (profile?.is_admin !== true) throw new ApiError(403, "forbidden", "릴스는 운영자 계정으로만 만들 수 있어요.");
    const cloud = process.env.REEL_CLOUD_WORKER === "1"
      ? createClient(url, key, { auth: authOptions, global: { fetch: reelBridgeFetch(reelAdmin().storage, userId) } })
      : db;
    return await handler({ userId, email: data.user.email ?? "", siteDb: db, db: cloud });
  } catch (error) {
    if (error instanceof ApiError) return apiJson({ error: { code: error.code, message: error.message } }, error.status);
    console.error("Reel API:", error instanceof Error ? error.name : "unknown");
    return apiJson({ error: { code: "internal_error", message: "영상 작업을 처리하지 못했어요." } }, 500);
  }
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_request", "요청 내용을 확인해 주세요.");
  const decoder = new TextDecoder();
  let size = 0;
  let raw = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16 * 1024) {
        await reader.cancel();
        throw new ApiError(413, "too_large", "요청이 너무 커요.");
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    const checked = schema.safeParse(JSON.parse(raw));
    if (checked.success) return checked.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
  } finally {
    reader.releaseLock();
  }
  throw new ApiError(400, "invalid_request", "입력한 주소, 색 또는 문구를 확인해 주세요.");
}

export function checkDb(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === "reel_worker_unavailable") {
    throw new ApiError(503, "reel_worker_unavailable", "영상 처리 서버에 연결되지 않았어요. 잠시 후 다시 시도해 주세요.");
  }
  if (error.code === "P0001") {
    if (["analysis_limit", "render_limit", "upload_limit"].includes(error.message)) {
      throw new ApiError(429, error.message, reelError(error.message));
    }
    if (error.message === "template_not_ready") {
      throw new ApiError(409, error.message, reelError(error.message));
    }
    if (error.message === "invalid_source_upload") throw new ApiError(400, error.message, reelError(error.message));
  }
  if (["PGRST202", "PGRST205", "42P01"].includes(error.code ?? "")) {
    throw new ApiError(503, "migration_required", "영상 기능을 쓰려면 데이터베이스 설정을 먼저 적용해야 해요.");
  }
  console.error("Reel database operation failed:", error.code ?? "unknown");
  throw new ApiError(500, "database_error", "영상 작업 정보를 불러오지 못했어요.");
}

export function notFound(): never {
  throw new ApiError(404, "not_found", "해당 영상 작업을 찾을 수 없어요.");
}

"use client";

import { supabase } from "@/app/lib/supabase";

export class ReelClientError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export async function reelRequest<T>(path: string, options: { body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new ReelClientError("unauthorized", "영상 자료를 보려면 로그인해 주세요.");
  const response = await fetch(`/api/templates${path}`, {
    method: options.body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
    signal: options.signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new ReelClientError(result?.error?.code ?? "request_failed", result?.error?.message ?? "요청을 처리하지 못했어요.");
  }
  return result as T;
}

export function readableError(error: unknown) {
  return error instanceof ReelClientError ? error.message : "연결이 끊겼어요. 다시 시도해 주세요.";
}

export function shouldRetryReelRead(error: unknown) {
  return error instanceof TypeError || (error instanceof ReelClientError && error.code === "reel_worker_unavailable");
}

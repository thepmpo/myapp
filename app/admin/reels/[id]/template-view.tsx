"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { readableError, ReelClientError, reelRequest, shouldRetryReelRead } from "@/app/lib/reels/client";
import { reelError } from "@/app/lib/reels/errors";
import type { TemplateRecord } from "@/app/lib/reels/types";
import ReelEditor from "./editor";
import { QueuedWorkerNotice } from "../studio-status";

export default function TemplateView({ id }: { id: string }) {
  const [template, setTemplate] = useState<TemplateRecord | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [loginRequired, setLoginRequired] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let next: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const data = await reelRequest<{ template: TemplateRecord }>(`/${id}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setTemplate(data.template);
        setError("");
        if (data.template.status === "queued" || data.template.status === "processing") {
          next = setTimeout(refresh, 3000);
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(readableError(cause));
        setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
        if (shouldRetryReelRead(cause)) next = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(next); };
  }, [id, retry]);

  return (
    <>
      <Link href="/admin/reels" className="text-sm font-semibold text-accent hover:underline">← 내 릴스 자료</Link>
      <header className="mb-6 mt-4">
        <h1 className="text-3xl font-bold tracking-tight">릴스 장면 편집</h1>
        {template?.source_url && <a className="mt-2 inline-block text-sm text-ink-soft underline" href={template.source_url} target="_blank" rel="noreferrer">인스타그램 원본 보기</a>}
        {template && !template.source_url && <p className="mt-2 text-sm text-ink-soft">업로드한 MP4</p>}
      </header>
      {error && (
        <div role="alert" className="rounded-lg border border-border p-4">
          <p className="text-sm text-red-700">{error}</p>
          {loginRequired ? <Link href="/login" className="mt-3 inline-block text-sm font-semibold underline">로그인하기</Link> :
            <button onClick={() => setRetry((n) => n + 1)} className="mt-3 text-sm font-semibold underline">다시 불러오기</button>}
        </div>
      )}
      {!template && !error && <p role="status">자료를 불러오는 중이에요.</p>}
      {template?.status === "failed" && (
        <div role="alert" className="rounded-lg border border-border p-4">
          <p>{reelError(template.error_code)}</p>
          {template.error_code === "download_failed" && (
            <Link href="/admin/reels#source-upload" className="mt-2 inline-block text-sm font-semibold text-accent underline">MP4 원본 올리기</Link>
          )}
        </div>
      )}
      {template && (template.status === "queued" || template.status === "processing") && (
        <p role="status" className="rounded-lg border border-border bg-paper p-4">
          {template.status === "queued" ? "정리를 기다리고 있어요." : "릴스를 장면으로 나누고 화면을 살펴보는 중이에요."}
          {" "}나중에 이 주소로 돌아와도 결과를 볼 수 있어요.
        </p>
      )}
      {template?.status === "queued" && <QueuedWorkerNotice kind="analysis" />}
      {template?.status === "ready" && template.attributes && <ReelEditor key={id} id={id} attributes={template.attributes} />}
    </>
  );
}

"use client";

import { useEffect, useState } from "react";
import { reelRequest } from "@/app/lib/reels/client";
import type { ReelStudioStatus } from "@/app/lib/reels/types";

const workerLabels = { analysis: "장면 분석", render: "영상 만들기" } as const;
const quotaLabels = { analysis: "분석", render: "영상 만들기", upload: "파일 올리기" } as const;
type WorkerKind = keyof typeof workerLabels;

function useStudioStatus() {
  const [status, setStatus] = useState<ReelStudioStatus | null>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const result = await reelRequest<ReelStudioStatus>("/status", { signal: controller.signal });
        if (!controller.signal.aborted) setStatus(result);
      } catch {
        if (!controller.signal.aborted) setStatus(null);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 15_000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  return status;
}

export function StudioStatus({ queued }: { queued: boolean }) {
  const status = useStudioStatus();
  return (
    <section aria-label="릴스 작업 상태" className="mb-6 grid max-w-2xl gap-4 rounded-xl border border-border bg-paper p-4 sm:grid-cols-2 sm:p-6">
      <div>
        <h2 className="text-sm font-semibold">처리 서버 연결</h2>
        <dl className="mt-2 space-y-1 text-sm">
          {(Object.keys(workerLabels) as WorkerKind[]).map((kind) => (
            <div className="flex justify-between gap-3" key={kind}>
              <dt className="text-ink-soft">{workerLabels[kind]}</dt>
              <dd className="font-semibold">{status === undefined ? "확인 중" : status?.worker[kind] ? "정상 대기" : "응답 없음"}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div>
        <h2 className="text-sm font-semibold">남은 일일 한도 <span className="text-xs font-normal text-ink-soft">(최근 24시간)</span></h2>
        <dl className="mt-2 space-y-1 text-sm">
          {(Object.keys(quotaLabels) as (keyof typeof quotaLabels)[]).map((kind) => (
            <div className="flex justify-between gap-3" key={kind}>
              <dt className="text-ink-soft">{quotaLabels[kind]}</dt>
              <dd className="font-semibold">{status ? `${status.remaining[kind]}회` : "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
      {queued && status !== undefined && !status?.worker.analysis && <WorkerNotice />}
      {status === null && <p className="text-xs text-ink-soft sm:col-span-2">연결이 돌아오면 남은 횟수를 다시 불러와요.</p>}
    </section>
  );
}

function WorkerNotice() {
  return (
    <p role="status" className="mt-2 rounded-lg border border-border bg-surface p-3 text-sm sm:col-span-2">
      처리 서버가 응답하지 않아 요청이 대기 중이에요. 서버가 다시 연결되면 자동으로 시작돼요.
    </p>
  );
}

export function QueuedWorkerNotice({ kind }: { kind: WorkerKind }) {
  const status = useStudioStatus();
  return status !== undefined && !status?.worker[kind] ? <WorkerNotice /> : null;
}

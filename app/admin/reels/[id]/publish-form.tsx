"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { readableError, reelRequest } from "@/app/lib/reels/client";

export default function PublishForm({ templateId, jobId }: { templateId: string; jobId: string }) {
  const router = useRouter();
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const values = new FormData(event.currentTarget);
    active.current = true;
    setPending(true);
    setError("");
    try {
      const { post } = await reelRequest<{ post: { id: number } }>(`/${templateId}/renders/${jobId}/publish`, {
        body: { title: String(values.get("title") ?? ""), content: String(values.get("content") ?? "") },
      });
      router.push(`/post/${post.id}`);
    } catch (error) {
      setError(readableError(error));
      active.current = false;
      setPending(false);
    }
  }

  return (
    <details className="mt-4 border-t border-border pt-3">
      <summary className="cursor-pointer text-sm font-semibold text-accent">게시글로 올리기</summary>
      <form onSubmit={submit} className="mt-3 grid gap-3">
        <label className="grid gap-1 text-sm">제목
          <input name="title" required maxLength={180} className="rounded-md border border-border bg-surface px-3 py-2" />
        </label>
        <label className="grid gap-1 text-sm">본문
          <textarea name="content" rows={4} maxLength={5000} className="rounded-md border border-border bg-surface px-3 py-2" />
        </label>
        <p className="text-xs text-ink-soft">등록하면 이 영상이 Circle 게시글에 공개돼요.</p>
        <button disabled={pending} className="w-fit rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {pending ? "등록 중…" : "영상이 담긴 글 등록하기"}
        </button>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </form>
    </details>
  );
}

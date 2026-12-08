"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readableError, ReelClientError, reelRequest } from "@/app/lib/reels/client";
import { normalizeReelUrl } from "@/app/lib/reels/schema";
import type { TemplateRecord } from "@/app/lib/reels/types";

const statusLabel = { queued: "대기 중", processing: "정리 중", ready: "정리 완료", failed: "정리 실패" } as const;

export default function TemplatesClient() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [items, setItems] = useState<Omit<TemplateRecord, "attributes">[]>([]);
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [loginRequired, setLoginRequired] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    reelRequest<{ templates: Omit<TemplateRecord, "attributes">[] }>("", { signal: ctl.signal })
      .then(({ templates }) => { if (!ctl.signal.aborted) setItems(templates); })
      .catch((cause) => {
        if (ctl.signal.aborted) return;
        setError(readableError(cause));
        setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
      }).finally(() => { if (!ctl.signal.aborted) setLoaded(true); });
    return () => ctl.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!normalizeReelUrl(url.trim())) {
      setError("인스타그램 릴스 주소를 붙여넣어 주세요.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const { template } = await reelRequest<{ template: TemplateRecord }>("/analyze", { body: { url } });
      router.push(`/admin/reels/${template.id}`);
    } catch (cause) {
      setError(readableError(cause));
      setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <header className="mb-8 max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">릴스 자료</h1>
        <p className="mt-3 leading-relaxed text-ink-soft">릴스를 장면으로 나눠 보고, 글자와 색을 바꿔 내 영상의 초안을 만들어요.</p>
      </header>
      {loginRequired ? (
        <Link href="/login" className="inline-block rounded-md bg-accent px-4 py-2 font-semibold text-white">로그인하기</Link>
      ) : (
        <form onSubmit={submit} className="grid max-w-2xl gap-3 rounded-xl border border-border bg-paper p-4 sm:p-6">
          <label htmlFor="reel-url" className="text-sm font-semibold">인스타그램 릴스 주소</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="reel-url" type="url" value={url} onChange={(event) => setUrl(event.target.value)}
              placeholder="https://www.instagram.com/reel/…" maxLength={600} required
              className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2.5 text-sm" />
            <button disabled={pending} className="rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {pending ? "요청하는 중…" : "장면 정리하기"}
            </button>
          </div>
          <p className="text-xs leading-relaxed text-ink-soft">공개된 60초 이하 릴스를 넣어주세요. 같은 주소는 이미 정리한 결과를 다시 열어요.</p>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {!loginRequired && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold">내 자료</h2>
          {!loaded ? <p role="status" className="text-sm text-ink-soft">자료를 불러오는 중이에요.</p> : items.length === 0 && !error ? (
            <p className="text-sm text-ink-soft">아직 올린 릴스가 없어요.</p>
          ) : (
            <ul className="grid gap-2">
              {items.map((item) => (
                <li key={item.id}>
                  <Link href={`/admin/reels/${item.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 hover:border-accent">
                    <span className="min-w-0 break-all text-sm">{item.source_url}</span>
                    <span className="text-xs font-semibold text-ink-soft">{statusLabel[item.status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

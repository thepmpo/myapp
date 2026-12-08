"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/app/lib/supabase";
import { readableError, ReelClientError, reelRequest, shouldRetryReelRead } from "@/app/lib/reels/client";
import { MAX_ASSET_BYTES, normalizeReelUrl } from "@/app/lib/reels/schema";
import { REEL_MEDIA_BUCKET, type TemplateRecord } from "@/app/lib/reels/types";
import { StudioStatus } from "./studio-status";

const statusLabel = { queued: "대기 중", processing: "정리 중", ready: "정리 완료", failed: "정리 실패" } as const;

export default function TemplatesClient() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sourcePath, setSourcePath] = useState<string>();
  const [items, setItems] = useState<Omit<TemplateRecord, "attributes">[]>([]);
  const [pending, setPending] = useState<"url" | "file" | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [fileError, setFileError] = useState("");
  const [loginRequired, setLoginRequired] = useState(false);

  useEffect(() => {
    const ctl = new AbortController();
    let next: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const { templates } = await reelRequest<{ templates: Omit<TemplateRecord, "attributes">[] }>("", { signal: ctl.signal });
        if (ctl.signal.aborted) return;
        setItems(templates);
        setListError("");
        if (templates.some((item) => item.status === "queued" || item.status === "processing")) {
          next = setTimeout(refresh, 5000);
        }
      } catch (cause) {
        if (ctl.signal.aborted) return;
        setListError(readableError(cause));
        setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
        if (shouldRetryReelRead(cause)) next = setTimeout(refresh, 5000);
      } finally {
        if (!ctl.signal.aborted) setLoaded(true);
      }
    }
    void refresh();
    return () => { ctl.abort(); clearTimeout(next); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!normalizeReelUrl(url.trim())) {
      setError("인스타그램 릴스 주소를 붙여넣어 주세요.");
      return;
    }
    setPending("url");
    setError("");
    try {
      const { template } = await reelRequest<{ template: TemplateRecord }>("/analyze", { body: { url } });
      router.push(`/admin/reels/${template.id}`);
    } catch (cause) {
      setError(readableError(cause));
      setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
    } finally {
      setPending(null);
    }
  }

  async function submitFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !/\.mp4$/i.test(file.name) || !file.size || file.size > MAX_ASSET_BYTES) {
      setFileError("25MB 이하인 MP4 파일을 골라주세요.");
      return;
    }
    setPending("file");
    setFileError("");
    try {
      let path = sourcePath;
      if (!path) {
        const { asset } = await reelRequest<{ asset: { path: string; token: string } }>("/assets", {
          body: { contentType: "video/mp4", purpose: "source", size: file.size },
        });
        const { error: uploadError } = await supabase.storage.from(REEL_MEDIA_BUCKET)
          .uploadToSignedUrl(asset.path, asset.token, file, { contentType: "video/mp4" });
        if (uploadError) throw new ReelClientError("upload_failed", "파일을 올리지 못했어요. 다시 시도해 주세요.");
        path = asset.path;
        setSourcePath(path);
      }
      const { template } = await reelRequest<{ template: TemplateRecord }>("/analyze", { body: { sourcePath: path } });
      router.push(`/admin/reels/${template.id}`);
    } catch (cause) {
      setFileError(readableError(cause));
      setLoginRequired(cause instanceof ReelClientError && cause.code === "unauthorized");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <header className="mb-8 max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">릴스 자료</h1>
        <p className="mt-3 leading-relaxed text-ink-soft">릴스를 장면으로 나눠 보고, 글자와 색을 바꿔 내 영상의 초안을 만들어요.</p>
      </header>
      {!loginRequired && <StudioStatus queued={items.some((item) => item.status === "queued")} />}
      {loginRequired ? (
        <Link href="/login" className="inline-block rounded-md bg-accent px-4 py-2 font-semibold text-white">로그인하기</Link>
      ) : (
        <form onSubmit={submit} className="grid max-w-2xl gap-3 rounded-xl border border-border bg-paper p-4 sm:p-6">
          <label htmlFor="reel-url" className="text-sm font-semibold">인스타그램 릴스 주소</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="reel-url" type="url" value={url} onChange={(event) => setUrl(event.target.value)}
              placeholder="https://www.instagram.com/reel/…" maxLength={600} required disabled={pending !== null}
              className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2.5 text-sm" />
            <button disabled={pending !== null} className="rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {pending === "url" ? "요청하는 중…" : "장면 정리하기"}
            </button>
          </div>
          <p className="text-xs leading-relaxed text-ink-soft">공개된 60초 이하 릴스를 넣어주세요. 같은 주소는 이미 정리한 결과를 다시 열어요.</p>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {loginRequired && listError && <p role="alert" className="mt-3 text-sm text-red-700">{listError}</p>}
      {!loginRequired && (
        <form id="source-upload" onSubmit={submitFile} className="mt-4 grid max-w-2xl scroll-mt-6 gap-3 rounded-xl border border-border bg-paper p-4 sm:p-6">
          <label htmlFor="reel-file" className="text-sm font-semibold">MP4 원본 파일 올리기</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="reel-file" type="file" accept=".mp4,video/mp4" required disabled={pending !== null}
              aria-describedby="reel-file-help" onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setSourcePath(undefined);
                setFileError("");
              }} className="min-w-0 flex-1 rounded-md border border-border bg-surface px-3 py-2.5 text-sm" />
            <button disabled={pending !== null || !file} className="rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {pending === "file" ? "올리는 중…" : "파일로 장면 정리하기"}
            </button>
          </div>
          <p id="reel-file-help" className="text-xs leading-relaxed text-ink-soft">인스타그램 주소로 영상을 받지 못하면 이 방법을 쓰세요. 60초 이하, 25MB 이하의 MP4를 올릴 수 있어요.</p>
          {fileError && <p role="alert" className="text-sm text-red-700">{fileError}</p>}
        </form>
      )}
      {!loginRequired && (
        <section className="mt-10">
          <h2 className="mb-4 text-lg font-semibold">내 자료</h2>
          {listError && <p role="alert" className="mb-3 text-sm text-red-700">{listError}</p>}
          {!loaded ? <p role="status" className="text-sm text-ink-soft">자료를 불러오는 중이에요.</p> : items.length === 0 && !listError ? (
            <p className="text-sm text-ink-soft">아직 올린 릴스가 없어요.</p>
          ) : (
            <ul className="grid gap-2">
              {items.map((item) => (
                <li key={item.id}>
                  <Link href={`/admin/reels/${item.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-4 py-3 hover:border-accent">
                    <span className="min-w-0 break-all text-sm">{item.source_url ?? "업로드한 MP4"}</span>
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

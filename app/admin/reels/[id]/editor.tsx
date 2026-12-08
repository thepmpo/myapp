"use client";

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { supabase } from "@/app/lib/supabase";
import { readableError, ReelClientError, reelRequest, shouldRetryReelRead } from "@/app/lib/reels/client";
import { QueuedWorkerNotice } from "../studio-status";
import { reelError } from "@/app/lib/reels/errors";
import { reelGraphic, visualLabels, REEL_WIDTH, REEL_HEIGHT } from "@/app/lib/reels/graphics";
import {
  assetRequestSchema, fontSchema, motionSchema, positionSchema, transitionSchema, visualSchema, weightSchema,
  type ReelAttributes, type ReelStyle, type RenderRequest,
} from "@/app/lib/reels/schema";
import { REEL_MEDIA_BUCKET, type RenderRecord } from "@/app/lib/reels/types";
import styles from "./editor.module.css";
import PublishForm from "./publish-form";

type Edit = NonNullable<RenderRequest["scenes"]>[number];
type LocalAsset = { url: string; video: boolean };
const controls = "w-full rounded-md border border-border bg-surface px-3 py-2 text-sm";
const roleLabel = { hook: "시작", body: "전개", cta: "다음 행동" };
const motions = { none: "움직임 없음", "fade-in": "천천히 나타남", "slide-up": "위로 올라옴", "zoom-in": "조금 커짐" };
const positions = { top: "위", center: "가운데", bottom: "아래" };
const transitions = { cut: "바로 바뀜", fade: "부드럽게 바뀜" };
const fonts = { sans: "단정한 글자", serif: "끝에 장식이 있는 글자", mono: "폭이 일정한 글자" };
const weights = { regular: "보통", bold: "굵게" };
const jobLabels = { queued: "대기 중", processing: "만드는 중", ready: "완료", failed: "실패" };
const action = "rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

function labelOptions<T extends string>(options: Record<T, string>) {
  return Object.entries(options).map(([key, label]) => <option key={key} value={key}>{String(label)}</option>);
}

function studioFont(font: ReelStyle["font"]) {
  return { sans: "var(--font-noto-sans-kr), sans-serif", serif: "serif", mono: "monospace" }[font];
}

function shapeStyle(shape: ReturnType<typeof reelGraphic>["marker"]): CSSProperties {
  const radius = Math.min(shape.radius, shape.width / 2, shape.height / 2);
  return {
    left: `${shape.x / REEL_WIDTH * 100}%`, top: `${shape.y / REEL_HEIGHT * 100}%`,
    width: `${shape.width / REEL_WIDTH * 100}%`, height: `${shape.height / REEL_HEIGHT * 100}%`,
    borderRadius: `${radius / shape.width * 100}% / ${radius / shape.height * 100}%`, background: shape.color,
  };
}

export default function ReelEditor({ id, attributes }: { id: string; attributes: ReelAttributes }) {
  const [style, setStyle] = useState(attributes.style);
  const [current, setCurrent] = useState(attributes.scenes[0].id);
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [assets, setAssets] = useState<Record<number, LocalAsset>>({});
  const objectUrls = useRef(new Map<number, string>());
  const [play, setPlay] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [jobError, setJobError] = useState("");
  const [jobs, setJobs] = useState<RenderRecord[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<RenderRecord | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [reference, setReference] = useState<{ sceneId: number; url: string | null } | null>(null);

  useEffect(() => {
    const urls = objectUrls.current;
    return () => { for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); };
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    reelRequest<{ renders: RenderRecord[] }>(`/${id}/renders`, { signal: ctl.signal })
      .then(({ renders }) => { if (!ctl.signal.aborted) setJobs(renders); })
      .catch((cause) => { if (!ctl.signal.aborted) setJobError(readableError(cause)); });
    return () => ctl.abort();
  }, [id]);

  useEffect(() => {
    if (!jobId) return;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function readJob() {
      try {
        const data = await reelRequest<{ render: RenderRecord }>(`/${id}/renders/${jobId}`, { signal: ctl.signal });
        if (ctl.signal.aborted) return;
        setJob(data.render);
        setJobError("");
        if (data.render.status === "queued" || data.render.status === "processing") {
          timer = setTimeout(readJob, 2500);
        } else {
          setJobs((old) => old.map((entry) => entry.id === data.render.id ? data.render : entry));
        }
      } catch (cause) {
        if (ctl.signal.aborted) return;
        setJobError(readableError(cause));
        if (shouldRetryReelRead(cause)) timer = setTimeout(readJob, 5000);
      }
    }
    void readJob();
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [id, jobId, refresh]);

  const source = attributes.scenes.find((scene) => scene.id === current) ?? attributes.scenes[0];
  const referenceSceneId = source.referenceFrame ? source.id : null;
  useEffect(() => {
    if (!referenceSceneId) return;
    const controller = new AbortController();
    reelRequest<{ url: string }>(`/${id}/reference/${referenceSceneId}`, { signal: controller.signal })
      .then(({ url }) => { if (!controller.signal.aborted) setReference({ sceneId: referenceSceneId, url }); })
      .catch(() => { if (!controller.signal.aborted) setReference({ sceneId: referenceSceneId, url: null }); });
    return () => controller.abort();
  }, [id, referenceSceneId]);
  const edit = edits[source.id];
  const asset = assets[source.id];
  const text = edit?.text ?? source.suggestedText;
  const position = edit?.textPosition ?? source.textPosition;
  const motion = edit?.motion ?? source.motion;
  const transition = edit?.transition ?? source.transition;
  const visual = edit?.visual ?? source.visual ?? visualSchema.options[(source.id - 1) % visualSchema.options.length];
  const graphic = reelGraphic(visual, position, style);
  const previewBackground = style.gradient.enabled ? `linear-gradient(145deg, ${style.background}, ${style.gradient.to})` : style.background;
  const previewText: CSSProperties = {
    color: style.textColor, fontFamily: studioFont(style.font), fontWeight: style.weight === "bold" ? 700 : 400,
    textShadow: style.glow ? `2px 2px 7px ${style.accent}` : undefined,
  };
  const previewMotion = motion === "fade-in" ? styles.fadeIn : motion === "slide-up" ? styles.slideUp : "";
  const positionClass = { top: "justify-start pt-[14%]", center: "justify-center", bottom: "justify-end pb-[21%]" }[position];

  function patch(sceneId: number, values: Partial<Edit>) {
    setEdits((old) => ({ ...old, [sceneId]: { ...old[sceneId], id: sceneId, ...values } }));
  }

  function clearAsset(sceneId: number) {
    const url = objectUrls.current.get(sceneId);
    if (url) URL.revokeObjectURL(url);
    objectUrls.current.delete(sceneId);
    setAssets((old) => {
      const next = { ...old };
      delete next[sceneId];
      return next;
    });
    patch(sceneId, { asset: null });
  }

  async function upload(event: ChangeEvent<HTMLInputElement>, sceneId: number) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const request = assetRequestSchema.safeParse({ contentType: file.type, size: file.size });
    if (!request.success) {
      setError("25MB 이하인 JPG, PNG, WebP 또는 MP4 파일을 골라주세요.");
      return;
    }
    setUploading(true);
    setError("");
    try {
      const data = await reelRequest<{ asset: { path: string; token: string } }>("/assets", { body: request.data });
      const { error: uploadError } = await supabase.storage.from(REEL_MEDIA_BUCKET)
        .uploadToSignedUrl(data.asset.path, data.asset.token, file, { contentType: file.type });
      if (uploadError) throw new ReelClientError("upload_failed", "파일을 올리지 못했어요.");
      clearAsset(sceneId);
      const url = URL.createObjectURL(file);
      objectUrls.current.set(sceneId, url);
      setAssets((old) => ({ ...old, [sceneId]: { url, video: file.type === "video/mp4" } }));
      patch(sceneId, { asset: data.asset.path });
    } catch (cause) {
      setError(readableError(cause));
    } finally {
      setUploading(false);
    }
  }

  async function enqueue() {
    setSubmitting(true);
    setError("");
    try {
      const { render } = await reelRequest<{ render: RenderRecord }>(`/${id}/renders`, {
        body: {
          style: { background: style.background, accent: style.accent, textColor: style.textColor, font: style.font,
            weight: style.weight, glow: style.glow, gradient: style.gradient },
          scenes: Object.values(edits),
        } satisfies RenderRequest,
      });
      setJobs((old) => [render, ...old.filter((entry) => entry.id !== render.id)].slice(0, 12));
      setJob(render);
      setJobId(render.id);
      setRefresh((n) => n + 1);
    } catch (cause) {
      setError(readableError(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap gap-x-5 gap-y-1 border-y border-border py-3 text-xs text-ink-soft">
        <span>원본 {attributes.meta.duration.toFixed(1)}초 · {attributes.meta.aspectRatio}</span>
        <span>{attributes.scenes.length}개 장면 · 분당 {attributes.meta.cutTempo.cutsPerMinute.toFixed(1)}회 {attributes.meta.cutTempo.detection === "visual-changes" ? "화면 변화(추정)" : "전환"}</span>
        <span>{attributes.meta.bpm ? `음악 빠르기 추정: 분당 ${attributes.meta.bpm}박` : "음악 빠르기 확인 안 됨"}</span>
      </div>
      <div className={`grid gap-7 ${referenceSceneId ? "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]" : "lg:grid-cols-[minmax(245px,0.7fr)_minmax(0,1.3fr)]"}`}>
        <section className="min-w-0">
          <h2 className="mb-2 text-base font-semibold">미리보기</h2>
          <p className="mb-3 text-xs text-ink-soft">원본에서 읽은 색과 배치에 맞춰 그래픽이 들어가요. 내 사진이나 영상을 넣어 바꿀 수도 있어요.</p>
          <div className={referenceSceneId ? "mx-auto grid max-w-[580px] grid-cols-2 gap-2 sm:gap-3" : ""}>
            {referenceSceneId && <figure className="min-w-0">
              <figcaption className="mb-1 text-xs font-semibold">원본 장면</figcaption>
              <div className="grid aspect-[9/16] place-items-center overflow-hidden rounded-2xl border border-border bg-paper text-center text-xs text-ink-soft">
                {reference?.sceneId === referenceSceneId && reference.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={reference.url} alt={`인스타그램 원본 장면 ${referenceSceneId}`} className="h-full w-full object-cover" />
                ) : <span className="px-2">{reference?.sceneId === referenceSceneId ? "원본 사진을 불러오지 못했어요." : "원본 사진을 불러오는 중이에요."}</span>}
              </div>
            </figure>}
            <figure className="min-w-0">
              {referenceSceneId && <figcaption className="mb-1 text-xs font-semibold">내가 만들 영상</figcaption>}
          <div key={`${source.id}:${visual}:${play}`} className={`relative mx-auto flex aspect-[9/16] w-full ${referenceSceneId ? "" : "max-w-[280px]"} overflow-hidden rounded-2xl border border-border shadow-sm ${styles.preview}`}>
            <div className={`absolute inset-0 ${motion === "zoom-in" ? styles.zoomIn : ""}`} style={{ background: previewBackground }}>
              {asset?.video ? <video src={asset.url} muted playsInline autoPlay loop className="h-full w-full object-cover" /> : asset ? (
                <div aria-label="올린 사진" role="img" className="h-full w-full bg-cover bg-center" style={{ backgroundImage: `url("${asset.url}")` }} />
              ) : null}
            </div>
            {!asset && <div aria-hidden className={`pointer-events-none absolute inset-0 ${styles.graphicIntro}`}>
              {graphic.shapes.map((shape, index) => <span key={index} className="absolute" style={shapeStyle(shape)} />)}
              <span className={`absolute ${styles.graphicScan}`} style={{
                ...shapeStyle(graphic.marker), "--scan-distance": `${100 * graphic.travel / graphic.marker.width}%`,
                "--scene-time": `${source.end - source.start}s`,
              } as CSSProperties} />
            </div>}
            {asset && <div className="absolute inset-0 bg-black/40" />}
            <div className={`relative flex w-full flex-col items-center px-[10%] text-center ${positionClass} ${previewMotion}`}>
              <span aria-hidden className="mb-3 h-1 w-7 rounded-full" style={{ background: style.accent }} />
              <span className="break-words text-lg leading-snug" style={previewText}>{text || "새 문구"}</span>
            </div>
          </div>
            </figure>
          </div>
          <button className="mx-auto mt-3 block rounded-md border border-border px-3 py-1.5 text-sm" onClick={() => setPlay((n) => n + 1)}>
            움직임 다시 보기
          </button>
          <div aria-label="장면 선택" className="mt-5 grid grid-cols-2 gap-2">
            {attributes.scenes.map((scene) => (
              <button key={scene.id} aria-pressed={current === scene.id} onClick={() => setCurrent(scene.id)}
                className={`rounded-lg border px-3 py-2.5 text-left text-sm ${current === scene.id ? "border-accent bg-paper" : "border-border hover:bg-paper"}`}>
                <span className="block font-semibold">장면 {scene.id} · {roleLabel[scene.role]}</span>
                <span className="block text-xs text-ink-soft">{scene.start.toFixed(1)}–{scene.end.toFixed(1)}초</span>
              </button>
            ))}
          </div>
        </section>
        <div className="grid min-w-0 content-start gap-4">
          <details open className="rounded-xl border border-border p-4">
            <summary className="cursor-pointer text-base font-semibold">장면 {source.id} 바꾸기</summary>
            <p className="my-3 text-sm leading-relaxed text-ink-soft">{source.composition}</p>
            <div className="grid gap-3">
              <label className="grid gap-1 text-sm">글자
                <input className={controls} value={text} maxLength={100} onChange={(e) => patch(source.id, { text: e.target.value })} />
              </label>
              {!asset && <label className="grid gap-1 text-sm">그래픽 구성
                <select className={controls} value={visual} onChange={(e) => patch(source.id, { visual: visualSchema.parse(e.target.value) })}>{labelOptions(visualLabels)}</select>
              </label>}
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm">글자가 나올 곳
                  <select className={controls} value={position} onChange={(e) => patch(source.id, { textPosition: positionSchema.parse(e.target.value) })}>{labelOptions(positions)}</select>
                </label>
                <label className="grid gap-1 text-sm">움직임
                  <select className={controls} value={motion} onChange={(e) => patch(source.id, { motion: motionSchema.parse(e.target.value) })}>{labelOptions(motions)}</select>
                </label>
                <label className="grid gap-1 text-sm">장면 바뀌는 방법
                  <select className={controls} value={transition} onChange={(e) => patch(source.id, { transition: transitionSchema.parse(e.target.value) })}>{labelOptions(transitions)}</select>
                </label>
              </div>
              <label className="grid gap-1 text-sm">내 사진 또는 영상으로 바꾸기
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" disabled={uploading || submitting}
                  className={controls} onChange={(e) => void upload(e, source.id)} />
                <span className="text-xs text-ink-soft">{uploading ? "파일을 올리는 중이에요." : "25MB까지 올릴 수 있어요. 원본 릴스는 새 영상에 들어가지 않아요."}</span>
              </label>
              {asset && <button className="justify-self-start text-sm font-semibold underline" onClick={() => clearAsset(source.id)}>교체 파일 빼기</button>}
            </div>
          </details>
          <details open className="rounded-xl border border-border p-4">
            <summary className="cursor-pointer text-base font-semibold">전체 색과 글꼴</summary>
            <p className="my-3 text-sm leading-relaxed text-ink-soft">{attributes.style.layoutRule}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {([
                ["background", "배경색"], ["accent", "포인트 색"], ["textColor", "글자색"],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input type="color" value={style[key]} onChange={(e) => setStyle({ ...style, [key]: e.target.value })} /> {label}
                </label>
              ))}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={style.gradient.enabled} onChange={(e) => setStyle({ ...style, gradient: { ...style.gradient, enabled: e.target.checked } })} /> 배경에 두 색 섞기
              </label>
              {style.gradient.enabled && <label className="flex items-center gap-2 text-sm">
                <input type="color" value={style.gradient.to} onChange={(e) => setStyle({ ...style, gradient: { ...style.gradient, to: e.target.value } })} /> 두 번째 배경색
              </label>}
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={style.glow} onChange={(e) => setStyle({ ...style, glow: e.target.checked })} /> 글자에 빛 번짐
              </label>
              <label className="grid gap-1 text-sm">글자 모양
                <select className={controls} value={style.font} onChange={(e) => setStyle({ ...style, font: fontSchema.parse(e.target.value) })}>{labelOptions(fonts)}</select>
              </label>
              <label className="grid gap-1 text-sm">글자 굵기
                <select className={controls} value={style.weight} onChange={(e) => setStyle({ ...style, weight: weightSchema.parse(e.target.value) })}>{labelOptions(weights)}</select>
              </label>
            </div>
          </details>
          <section className="rounded-xl border border-border bg-paper p-4">
            <h2 className="font-semibold">새 영상 만들기</h2>
            <p className="my-2 text-sm text-ink-soft">지금 설정으로 세로 MP4를 만들어요. 이 단계에서 AI를 다시 호출하지 않아요.</p>
            <button className={action} disabled={uploading || submitting || Object.values(edits).some((value) => value.text !== undefined && !value.text.trim())}
              onClick={() => void enqueue()}>{submitting ? "요청 중…" : "MP4 만들기"}</button>
            {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
            {jobError && <p role="alert" className="mt-3 text-sm text-red-700">{jobError}</p>}
            {job && <p role="status" className="mt-3 text-sm">
              {job.status === "failed" ? reelError(job.error_code) : `영상: ${jobLabels[job.status]}`}
            </p>}
            {job?.status === "queued" && <QueuedWorkerNotice kind="render" />}
            {job?.status === "ready" && job.downloadUrl && (
              <div className="mt-3 flex flex-wrap gap-3">
                <a className="text-sm font-semibold text-accent underline" href={job.downloadUrl}>MP4 내려받기</a>
                <button className="text-sm underline" onClick={() => setRefresh((n) => n + 1)}>다운로드 링크 새로 고침</button>
              </div>
            )}
            {job?.status === "ready" && <PublishForm key={job.id} templateId={id} jobId={job.id} />}
            {jobs.length > 0 && <ul className="mt-4 space-y-2 border-t border-border pt-3">
              {jobs.map((entry) => (
                <li key={entry.id}>
                  <button className="text-left text-sm underline" onClick={() => { setJob(entry); setJobId(entry.id); setRefresh((n) => n + 1); }}>
                    {new Date(entry.created_at).toLocaleString("ko-KR")} · {jobLabels[entry.status]}
                  </button>
                </li>
              ))}
            </ul>}
          </section>
        </div>
      </div>
    </>
  );
}

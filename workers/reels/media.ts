import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { MAX_ASSET_BYTES, MAX_SCENES, MAX_SECONDS, normalizeReelUrl } from "../../app/lib/reels/schema";
import { gridFilter, measureVisuals } from "./evidence";

const execute = promisify(execFile);
export const ffmpeg = process.env.REEL_FFMPEG || "ffmpeg";
const ffprobe = process.env.REEL_FFPROBE || "ffprobe";
const ytDlp = process.env.REEL_YTDLP || "yt-dlp";
const subprocessEnv = Object.fromEntries([
  "PATH", "LANG", "LC_ALL", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy",
].flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));

export class ReelWorkError extends Error {
  constructor(readonly code: string) { super(code); }
}

export function command(executable: string, args: string[], options: { cwd: string; timeout?: number }) {
  return execute(executable, args, {
    cwd: options.cwd,
    env: { ...subprocessEnv, NODE_ENV: process.env.NODE_ENV },
    timeout: options.timeout ?? 60_000,
    killSignal: "SIGKILL",
    maxBuffer: 2 * 1024 * 1024,
  });
}

export async function downloadReel(url: string, dir: string) {
  const reel = normalizeReelUrl(url);
  if (!reel || reel.url !== url) throw new ReelWorkError("download_failed");
  const file = join(dir, "source.mp4");
  try {
    await command(ytDlp, [
      "--ignore-config", "--no-plugin-dirs", "--no-playlist", "--no-progress", "--no-cache-dir",
      "--socket-timeout", "12", "--retries", "0", "--fragment-retries", "0",
      "--max-filesize", String(MAX_ASSET_BYTES), "--match-filter", "duration <=? 60",
      "--format", "bv*[height<=1920][ext=mp4]+ba[ext=m4a]/b[ext=mp4][height<=1920]/bv[ext=mp4][height<=1920]",
      "--merge-output-format", "mp4", "--output", file, "--", reel.url,
    ], { cwd: dir, timeout: 95_000 });
    const size = (await stat(file)).size;
    if (!size || size > MAX_ASSET_BYTES) throw new Error("invalid size");
    return file;
  } catch {
    throw new ReelWorkError("download_failed");
  }
}

type ProbeStream = {
  codec_type?: string;
  duration?: string;
  width?: number;
  height?: number;
  side_data_list?: { rotation?: number }[];
};

export async function probeMedia(file: string, dir: string) {
  const format = file.endsWith(".png") ? "png_pipe" : file.endsWith(".jpg") ? "jpeg_pipe" :
    file.endsWith(".webp") ? "webp_pipe" : "mov";
  const { stdout } = await command(ffprobe, [
    "-v", "error", "-protocol_whitelist", "file,pipe", "-f", format, "-show_streams", "-show_format", "-of", "json", file,
  ], { cwd: dir, timeout: 15_000 });
  const probe = JSON.parse(stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
  const video = probe.streams?.find((stream) => stream.codec_type === "video");
  if (!video?.width || !video.height || video.width * video.height > 4096 * 2160) {
    throw new ReelWorkError("invalid_video");
  }
  const rotated = video.side_data_list?.some(({ rotation }) => rotation !== undefined && rotation % 180 !== 0);
  return {
    width: rotated ? video.height : video.width,
    height: rotated ? video.width : video.height,
    duration: Number(video.duration ?? probe.format?.duration),
    audio: probe.streams?.some(({ codec_type }) => codec_type === "audio") ?? false,
  };
}

export type SceneInterval = { start: number; end: number };
type Cut = { time: number; score: number };
const round = (n: number) => Math.round(n * 1000) / 1000;

export function sceneIntervals(duration: number, candidates: Cut[]): SceneInterval[] {
  const points = [0, duration];
  for (const { time } of [...candidates].sort((a, b) => b.score - a.score || a.time - b.time)) {
    if (points.length > MAX_SCENES) break;
    const t = round(time);
    if (Number.isFinite(t) && t > 0 && t < duration && points.every((known) => Math.abs(t - known) >= 0.45)) {
      points.push(t);
    }
  }
  points.sort((a, b) => a - b);
  return points.slice(0, -1).map((start, i) => ({ start, end: points[i + 1] }));
}

async function detectCuts(file: string, dir: string, duration: number) {
  const { stdout } = await command(ffmpeg, [
    "-v", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", "-protocol_whitelist", "file,pipe",
    "-f", "mov", "-i", file, "-an", "-vf", "scale=320:-2,select=gt(scene\\,0.085),metadata=print:file=-", "-f", "null", "-",
  ], { cwd: dir, timeout: 80_000 });
  const matches = stdout.matchAll(/pts_time:([\d.]+)[^\n]*\n\s*lavfi\.scene_score=([\d.]+)/g);
  const candidates = Array.from(matches, ([, time, score]) => ({ time: Number(time), score: Number(score) }));
  const hard = sceneIntervals(duration, candidates.filter(({ score }) => score >= 0.30));
  if (hard.length > 1) return { intervals: hard, detection: "hard-cuts" as const };
  // For continuous demos, lower-scoring changes are useful review boundaries.
  // Keep them labeled as visual changes rather than claiming hard video cuts.
  const soft = sceneIntervals(duration, candidates);
  return { intervals: soft, detection: soft.length > 1 ? "visual-changes" as const : "no-cuts" as const };
}

export function estimateBpm(levels: number[]): number | null {
  // One value per 20 ms. Peaks use volume changes, so a steady tone or silence
  // does not appear to have a tempo. Unreliable estimates stay unset.
  if (levels.length < 300) return null;
  const onsets = levels.map((level, i) => i === 0 ? 0 : Math.max(0, level - levels[i - 1]));
  if (onsets.filter((level) => level > 0.015).length < 5) return null;
  const avg = onsets.reduce((a, b) => a + b, 0) / onsets.length;
  const centered = onsets.map((v) => v - avg);
  let best = { lag: 0, correlation: 0 };
  for (let lag = 17; lag <= 50; lag++) {
    let numerator = 0;
    let left = 0;
    let right = 0;
    for (let i = lag; i < centered.length; i++) {
      const a = centered[i];
      const b = centered[i - lag];
      numerator += a * b;
      left += a * a;
      right += b * b;
    }
    const correlation = numerator / Math.sqrt(left * right);
    // Favor the shorter period if both it and a multiple are plausible.
    if (correlation > best.correlation + 0.04) best = { lag, correlation };
  }
  return best.correlation >= 0.5 ? Math.round(3000 / best.lag) : null;
}

async function audioBpm(file: string, dir: string) {
  try {
    const pcm = join(dir, "audio.pcm");
    await command(ffmpeg, [
      "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-f", "mov", "-i", file,
      "-map", "0:a:0", "-vn", "-ar", "8000", "-ac", "1", "-t", String(MAX_SECONDS), "-f", "s16le", pcm,
    ], { cwd: dir, timeout: 25_000 });
    const samples = await readFile(pcm);
    const levels: number[] = [];
    for (let i = 0; i + 320 <= samples.length; i += 320) {
      let sum = 0;
      for (let j = i; j < i + 320; j += 2) sum += (samples.readInt16LE(j) / 32768) ** 2;
      levels.push(Math.sqrt(sum / 160));
    }
    return estimateBpm(levels);
  } catch {
    return null;
  }
}

function ratio(width: number, height: number) {
  if (Math.abs(width / height - 9 / 16) < 0.004) return "9:16";
  let a = width;
  let b = height;
  while (b !== 0) [a, b] = [b, a % b];
  return `${width / a}:${height / a}`;
}

async function sampleVisuals(file: string, dir: string, intervals: SceneInterval[]) {
  const path = join(dir, "visual-grid.rgb");
  await command(ffmpeg, [
    "-v", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", "-protocol_whitelist", "file,pipe", "-f", "mov", "-i", file, "-an",
    "-vf", gridFilter, "-pix_fmt", "rgb24", "-f", "rawvideo", path,
  ], { cwd: dir, timeout: 25_000 });
  return measureVisuals(await readFile(path), intervals);
}

export async function prepareReference(file: string, dir: string) {
  const video = await probeMedia(file, dir).catch(() => { throw new ReelWorkError("invalid_video"); });
  const duration = round(video.duration);
  if (!Number.isFinite(duration) || duration < 0.4 || duration > MAX_SECONDS) {
    throw new ReelWorkError("invalid_video");
  }
  const [{ intervals, detection }, bpm] = await Promise.all([
    detectCuts(file, dir, duration),
    video.audio ? audioBpm(file, dir) : null,
  ]);
  const frames: string[][] = [];
  const measured = sampleVisuals(file, dir, intervals).catch(() => null);
  let extraFrames = 2 * MAX_SCENES - 2 * intervals.length;
  for (const [index, { start, end }] of intervals.entries()) {
    const images: string[] = [];
    const extra = Math.min(4, Math.floor((end - start) / 6), extraFrames);
    extraFrames -= extra;
    const samples = 2 + extra;
    for (let i = 0; i < samples; i++) {
      const fraction = (i + 0.5) / samples;
      const image = join(dir, `frame-${index}-${fraction}.jpg`);
      await command(ffmpeg, [
        "-v", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", "-protocol_whitelist", "file,pipe",
        "-ss", (start + (end - start) * fraction).toFixed(3), "-f", "mov", "-i", file, "-an",
        "-frames:v", "1", "-vf", "scale=384:640:force_original_aspect_ratio=decrease", "-q:v", "4", image,
      ], { cwd: dir, timeout: 12_000 });
      images.push(`data:image/jpeg;base64,${(await readFile(image)).toString("base64")}`);
    }
    frames.push(images);
  }
  return {
    intervals,
    frames,
    evidence: await measured,
    meta: {
      duration,
      width: video.width,
      height: video.height,
      aspectRatio: ratio(video.width, video.height),
      bpm,
      cutTempo: {
        detection,
        cutsPerMinute: round((intervals.length - 1) * 60 / duration),
        averageSceneSeconds: round(duration / intervals.length),
      },
    },
  };
}

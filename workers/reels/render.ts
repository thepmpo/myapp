import { access, stat, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { MAX_ASSET_BYTES, visualSchema, type RenderSpec } from "../../app/lib/reels/schema";
import { reelGraphic, REEL_HEIGHT as HEIGHT, REEL_WIDTH as WIDTH } from "../../app/lib/reels/graphics";
import { command, ffmpeg, probeMedia, ReelWorkError } from "./media";

const FPS = 30;
const color = (hex: string) => `0x${hex.slice(1)}`;

const fontPaths = {
  sans: { regular: "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", bold: "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" },
  serif: { regular: "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc", bold: "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc" },
  mono: { regular: "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", bold: "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc" },
};

export function wrapCaption(text: string) {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  const segmenter = new Intl.Segmenter("ko", { granularity: "grapheme" });
  for (const { segment } of segmenter.segment(text)) {
    const size = /^[\u0020-\u007E]$/.test(segment) ? 1 : 2;
    if (width + size > 24 && line) {
      lines.push(line.trimEnd());
      line = "";
      width = 0;
    }
    if (width || segment.trim()) {
      line += segment;
      width += size;
    }
  }
  if (line) lines.push(line.trimEnd());
  return lines;
}

async function writeBackground(style: RenderSpec["style"], dir: string) {
  const background = color(style.background);
  const source = style.gradient.enabled
    ? `gradients=s=${WIDTH}x${HEIGHT}:c0=${background}:c1=${color(style.gradient.to)}:x0=0:y0=0:x1=${WIDTH}:y1=${HEIGHT}:speed=0`
    : `color=c=${background}:s=${WIDTH}x${HEIGHT}`;
  await command(ffmpeg, [
    "-v", "error", "-nostdin", "-filter_threads", "2", "-f", "lavfi", "-i", source,
    "-threads", "2", "-frames:v", "1", "background.png",
  ], { cwd: dir, timeout: 15_000 });
}

async function chooseFont(style: RenderSpec["style"], dir: string) {
  const fallback = fontPaths[style.font][style.weight];
  const font = process.env[`REEL_FONT_${style.font.toUpperCase()}_${style.weight.toUpperCase()}`] ||
    process.env.REEL_FONT_PATH || fallback;
  await access(resolve(font));
  await symlink(resolve(font), join(dir, "reel-font.ttf"));
}

async function writeGraphics(path: string, width: number, height: number, shapes: ReturnType<typeof reelGraphic>["shapes"]) {
  const data = Buffer.alloc(width * height * 4);
  for (const shape of shapes) {
    const rgba = Buffer.from(`${shape.color.slice(1)}ff`, "hex");
    const radius = Math.min(shape.radius, shape.width / 2, shape.height / 2);
    for (let row = 0; row < shape.height; row++) {
      const edge = Math.max(0, radius - Math.min(row + .5, shape.height - row - .5));
      const inset = Math.ceil(radius - Math.sqrt(radius * radius - edge * edge));
      const offset = ((shape.y + row) * width + shape.x) * 4;
      data.fill(rgba, offset + inset * 4, offset + (shape.width - inset) * 4);
    }
  }
  const header = Buffer.from(`P7\nWIDTH ${width}\nHEIGHT ${height}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n`);
  await writeFile(path, Buffer.concat([header, data]), { mode: 0o600 });
}

async function renderClip(
  scene: RenderSpec["scenes"][number],
  style: RenderSpec["style"],
  assetFile: string | undefined,
  dir: string,
) {
  const frames = Math.max(1, Math.round(scene.end * FPS) - Math.round(scene.start * FPS));
  const duration = frames / FPS;
  const image = !assetFile || /\.(jpg|png|webp)$/.test(assetFile);
  const asset = assetFile ?? "background.png";
  const imageCodec = asset.endsWith(".jpg") ? "mjpeg" : asset.endsWith(".webp") ? "webp" : "png";
  if (assetFile) await probeMedia(assetFile, dir).catch(() => { throw new ReelWorkError("invalid_asset"); });

  const lines = wrapCaption(scene.text);
  const textFile = `caption-${scene.id}.txt`;
  await writeFile(join(dir, textFile), lines.join("\n"), { encoding: "utf8", mode: 0o600 });
  const size = lines.length > 6 ? 32 : lines.length > 4 ? 40 : 48;
  const accent = color(style.accent);
  const background = color(style.background);
  const fg = color(style.textColor);
  const y = { top: "166", center: "(h-th)/2", bottom: "h-th-190" }[scene.textPosition];
  const textY = scene.motion === "slide-up" ? `'${y}+36*max(0,1-t/0.32)'` : `'${y}'`;
  const pad = scene.textPosition === "top" ? 116 : scene.textPosition === "bottom" ? HEIGHT - 105 : 552;
  const alpha = scene.motion === "fade-in" ? ":alpha='min(1,t/0.32)'" : "";
  const shadow = style.glow ? `:shadowcolor=${accent}@0.8:shadowx=3:shadowy=3` : "";
  const clip = `scene-${scene.id}.mp4`;
  const fadeTime = Math.min(0.2, duration / 3);
  const base = [
    `fps=${FPS}`,
    `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase:force_divisible_by=2`,
    `crop=${WIDTH}:${HEIGHT}`,
    "setsar=1",
    ...(scene.motion === "zoom-in" ? [
      `zoompan=z='min(1.07,1+on*0.0015)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${WIDTH}x${HEIGHT}:fps=${FPS}`,
    ] : []),
    ...(assetFile ? ["drawbox=x=0:y=0:w=iw:h=ih:color=black@0.38:t=fill"] : []),
  ];
  const captions = [
    `drawbox=x=52:y=${pad}:w=64:h=6:color=${accent}:t=fill`,
    `drawtext=fontfile=reel-font.ttf:textfile=${textFile}:expansion=none:fontsize=${size}:fontcolor=${fg}:x=(w-tw)/2:y=${textY}:line_spacing=12${alpha}${shadow}`,
    ...(scene.transition === "fade" && frames > 3 ? [
      `fade=t=in:st=0:d=${fadeTime.toFixed(3)}:color=${background}`,
      `fade=t=out:st=${(duration - fadeTime).toFixed(3)}:d=${fadeTime.toFixed(3)}:color=${background}`,
    ] : []),
  ];
  const picture = (name: string, codec: string) => ["-loop", "1", "-framerate", String(FPS), "-f", "image2", "-c:v", codec, "-i", name];
  const inputs = image ? picture(asset, imageCodec) : ["-stream_loop", "-1", "-f", "mov", "-i", asset];
  let filters = ["-vf", [...base, ...captions].join(",")];
  if (!assetFile) {
    const visual = scene.visual ?? visualSchema.options[(scene.id - 1) % visualSchema.options.length];
    const { shapes, marker, travel } = reelGraphic(visual, scene.textPosition, style);
    const graphic = `graphic-${scene.id}.pam`;
    const progress = `progress-${scene.id}.pam`;
    await Promise.all([
      writeGraphics(join(dir, graphic), WIDTH, HEIGHT, shapes),
      writeGraphics(join(dir, progress), marker.width, marker.height, [{ ...marker, x: 0, y: 0 }]),
    ]);
    inputs.push(...picture(graphic, "pam"), ...picture(progress, "pam"));
    filters = ["-filter_complex", [
      `[0:v]${base.join(",")}[base]`,
      "[base][1:v]overlay=x=0:y='24*pow(max(0,1-t/0.38),2)':format=auto[art]",
      `[art][2:v]overlay=x='${marker.x}+${travel}*min(t/${duration.toFixed(3)},1)':y='${marker.y}+24*pow(max(0,1-t/0.38),2)':format=auto,${captions.join(",")}[video]`,
    ].join(";"), "-map", "[video]"];
  }
  await command(ffmpeg, [
    "-v", "error", "-nostdin", "-threads", "2", "-filter_threads", "2", "-filter_complex_threads", "2", "-protocol_whitelist", "file,pipe",
    ...inputs, "-an", ...filters, "-frames:v", String(frames),
    "-c:v", "libx264", "-threads", "2", "-preset", "fast", "-crf", "23",
    "-maxrate", "2400k", "-bufsize", "3200k", "-pix_fmt", "yuv420p", clip,
  ], { cwd: dir, timeout: 45_000 });
  return clip;
}

export async function renderReel(spec: RenderSpec, dir: string, fetchAsset: (path: string) => Promise<string>) {
  await Promise.all([writeBackground(spec.style, dir), chooseFont(spec.style, dir)]);
  const clips: string[] = [];
  const assets = new Map<string, string>();
  for (const scene of spec.scenes) {
    if (scene.asset && !assets.has(scene.asset)) assets.set(scene.asset, await fetchAsset(scene.asset));
    clips.push(await renderClip(scene, spec.style, scene.asset ? assets.get(scene.asset) : undefined, dir));
  }
  await writeFile(join(dir, "segments.txt"), clips.map((name) => `file '${name}'`).join("\n"));
  const output = join(dir, "finished.mp4");
  await command(ffmpeg, [
    "-v", "error", "-nostdin", "-protocol_whitelist", "file,pipe", "-f", "concat", "-safe", "1", "-i", "segments.txt",
    "-map", "0:v:0", "-c:v", "copy", "-movflags", "+faststart", output,
  ], { cwd: dir, timeout: 25_000 });
  if ((await stat(output)).size > MAX_ASSET_BYTES) throw new ReelWorkError("render_failed");
  return output;
}

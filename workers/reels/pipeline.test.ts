import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { analyzeRequestSchema, assetRequestSchema, makeRenderSpec, normalizeReelUrl, ownsAsset, ownsSource, reelAttributesSchema, renderRequestSchema } from "../../app/lib/reels/schema";
import { command, estimateBpm, ffmpeg, prepareReference, probeMedia } from "./media";
import { renderReel } from "./render";
import { analyzeFrames } from "./vision";

const owner = "11111111-1111-4111-8111-111111111111";
const ownAsset = `${owner}/inputs/22222222-2222-4222-8222-222222222222.png`;
const ownVideo = `${owner}/inputs/44444444-4444-4444-8444-444444444444.mp4`;

test("only accepts and canonicalizes direct Instagram reel URLs", () => {
  assert.deepEqual(normalizeReelUrl("https://instagram.com/reel/DgESB3DO98F?igsh=abc"), {
    id: "DgESB3DO98F", url: "https://www.instagram.com/reel/DgESB3DO98F/",
  });
  for (const url of [
    "http://instagram.com/reel/DgESB3DO98F/",
    "https://www.instagram.com.example.org/reel/DgESB3DO98F/",
    "https://www.instagram.com@127.0.0.1/reel/DgESB3DO98F/",
    "https://www.instagram.com:81/reel/DgESB3DO98F/",
    "https://www.instagram.com/p/DgESB3DO98F/",
    "https://www.instagram.com/reel/%2e%2e%2fsecret/",
  ]) assert.equal(normalizeReelUrl(url), null);
  assert.equal(renderRequestSchema.safeParse({ style: { background: "red;movie=/etc/passwd" } }).success, false);
});

test("reports a supported audio tempo and leaves silence unset", () => {
  assert.equal(estimateBpm(Array.from({ length: 400 }, (_, i) => i % 25 === 0 ? 0.4 : 0)), 120);
  assert.equal(estimateBpm(Array.from({ length: 400 }, () => 0)), null);
});

test("only the owner can use a reserved MP4 path as an analysis source", () => {
  const sourcePath = `${owner}/inputs/sources/44444444-4444-4444-8444-444444444444.mp4`;
  assert.equal(analyzeRequestSchema.safeParse({ sourcePath }).success, true);
  assert.equal(analyzeRequestSchema.safeParse({ sourcePath: ownVideo }).success, false);
  assert.equal(analyzeRequestSchema.safeParse({ sourcePath, url: "https://www.instagram.com/reel/DgESB3DO98F/" }).success, false);
  assert.equal(ownsSource(owner, sourcePath), true);
  assert.equal(ownsSource("33333333-3333-4333-8333-333333333333", sourcePath), false);
  assert.equal(ownsAsset(owner, sourcePath), false);
  assert.equal(assetRequestSchema.safeParse({ purpose: "source", contentType: "video/mp4", size: 2000 }).success, true);
  assert.equal(assetRequestSchema.safeParse({ purpose: "source", contentType: "image/png", size: 2000 }).success, false);
});

test("segments a reference, calls vision once, and renders an edited MP4 with no extra AI call", { timeout: 120_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "pmpo-reel-test-"));
  try {
    await command(ffmpeg, [
      "-v", "error", "-nostdin", "-filter_complex_threads", "2",
      "-f", "lavfi", "-i", "color=c=red:s=270x480:r=30:d=1",
      "-f", "lavfi", "-i", "color=c=blue:s=270x480:r=30:d=1",
      "-f", "lavfi", "-i", "color=c=green:s=270x480:r=30:d=1",
      "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]", "-map", "[out]",
      "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p", "reference.mp4",
    ], { cwd: dir });
    const prepared = await prepareReference(join(dir, "reference.mp4"), dir);
    assert.deepEqual(prepared.intervals, [{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }]);
    assert.equal(prepared.meta.aspectRatio, "9:16");
    assert.equal(prepared.meta.cutTempo.cutsPerMinute, 40);
    assert.equal(prepared.meta.bpm, null);
    const providerStyle = {
      background: "#101820", accent: "#FF6677", textColor: "#FFFFFF", font: "sans", weight: "bold",
      glow: true, gradient: { enabled: true, to: "#2D4F89" }, layoutRule: "중앙에 글자를 놓아요.",
    };
    const providerScenes = prepared.intervals.map((_, i) => ({
      composition: "중앙에 글자를 놓아요.", textPosition: "center",
      motion: ["fade-in", "slide-up", "zoom-in"][i], transition: "fade",
      role: ["body", "body", "cta"][i], suggestedText: "새 장면을 보여줘요",
    }));
    const fixture = JSON.stringify({ style: providerStyle, scenes: providerScenes });
    let calls = 0;
    const response = await analyzeFrames(prepared, { apiKey: "test-only", model: "test-model" }, async (url, init) => {
      calls++;
      assert.equal(url, "https://api.openai.com/v1/responses");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.store, false);
      assert.equal(body.input[0].content.filter(({ type }: { type: string }) => type === "input_image").length, 6);
      return Response.json({ status: "completed", output: [{ type: "message", content: [{
        type: "output_text", text: fixture,
      }] }] });
    });
    assert.equal(calls, 1);
    assert.equal(response.scenes[2].end, 3);
    assert.equal(response.scenes[0].role, "hook");
    assert.notEqual(response.scenes[0].visual, response.scenes[1].visual);
    assert.notEqual(response.scenes[0].composition, response.scenes[1].composition);
    assert.notEqual(response.style.background, providerStyle.background);
    let localCalls = 0;
    const endpoint = new URL("http://127.0.0.1:5500/v1/chat/completions");
    const localResult = await analyzeFrames(prepared, { endpoint, model: "reel-vision" }, async (url, init) => {
      localCalls++;
      assert.equal(String(url), endpoint.href);
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.response_format.json_schema.schema.properties.scenes.minItems, 3);
      assert.equal(body.response_format.json_schema.schema.properties.scenes.maxItems, 3);
      assert.equal(body.response_format.json_schema.schema.properties.style.properties.background.pattern, "^#[0-9a-fA-F]{6}$");
      assert.equal(body.messages[0].content.filter(({ type }: { type: string }) => type === "image_url").length, 6);
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: fixture } }] });
    });
    assert.equal(localCalls, 1);
    assert.deepEqual(localResult, response);
    const invalid = structuredClone(response);
    invalid.scenes[1].start = 0.7;
    assert.equal(reelAttributesSchema.safeParse(invalid).success, false);
    assert.equal(makeRenderSpec(response, { scenes: [{ id: 99, text: "x" }] }, owner), null);
    assert.equal(makeRenderSpec(response, { scenes: [{ id: 1, text: "x" }, { id: 1, text: "y" }] }, owner), null);
    assert.equal(makeRenderSpec(response, { scenes: [{ id: 2, asset: ownAsset.replace(owner, "33333333-3333-4333-8333-333333333333") }] }, owner), null);

    await command(ffmpeg, [
      "-v", "error", "-f", "lavfi", "-i", "color=c=orange:s=270x480", "-frames:v", "1",
      "-threads", "1", "uploaded.png",
    ], { cwd: dir });
    const spec = makeRenderSpec(response, {
      text: "새 첫 문구: 100% 테스트",
      style: { accent: "#91CA71" },
      scenes: [{ id: 2, asset: ownAsset, text: "교체 완료" }, { id: 3, asset: ownVideo }],
    }, owner);
    assert.ok(spec);
    assert.equal(spec.scenes[0].text, "새 첫 문구: 100% 테스트");
    const usedAssets: string[] = [];
    const output = await renderReel(spec, dir, async (asset) => {
      usedAssets.push(asset);
      return join(dir, asset === ownAsset ? "uploaded.png" : "reference.mp4");
    });
    const result = await probeMedia(output, dir);
    assert.deepEqual({ width: result.width, height: result.height, duration: result.duration }, { width: 720, height: 1280, duration: 3 });
    assert.ok((await stat(output)).size > 1000);
    assert.deepEqual(usedAssets, [ownAsset, ownVideo]);
    const sampleGraphic = async (at: string, crop: string, path: string) => {
      await command(ffmpeg, ["-v", "error", "-ss", at, "-i", output, "-frames:v", "1",
        "-vf", crop, "-pix_fmt", "rgb24", "-f", "rawvideo", path], { cwd: dir });
      return readFile(join(dir, path));
    };
    const art = await sampleGraphic("0.43", "crop=580:306:68:795,scale=58:30", "graphic.rgb");
    const graphColors = new Set(Array.from({ length: art.length / 3 }, (_, i) => `${art[i * 3] >> 5}/${art[i * 3 + 1] >> 5}/${art[i * 3 + 2] >> 5}`));
    assert.ok(graphColors.size > 5, "The caption-free area should contain the colored graphic");
    const marker = "crop=528:22:92:1070";
    const early = await sampleGraphic("0.43", marker, "marker-early.rgb");
    const later = await sampleGraphic("0.73", marker, "marker-later.rgb");
    assert.ok(early.filter((value, index) => Math.abs(value - later[index]) > 40).length > 60, "The graphic marker should move");
    assert.equal(calls, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

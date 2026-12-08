import type { ReelVisual } from "../../app/lib/reels/schema";
import type { SceneInterval } from "./media";

const WIDTH = 40;
const HEIGHT = 72;
const PIXELS = WIDTH * HEIGHT;
const BYTES = PIXELS * 3;
const FPS = 4;
export const gridFilter = `fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=area`;
type RGB = [number, number, number];
type Color = { count: number; value: RGB };

function palette(frames: Buffer[]) {
  const bins = new Map<number, Color>();
  for (const frame of frames) {
    for (let i = 0; i < frame.length; i += 3) {
      const r = frame[i];
      const g = frame[i + 1];
      const b = frame[i + 2];
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      const entry = bins.get(key) ?? { count: 0, value: [0, 0, 0] };
      entry.count++;
      entry.value[0] += r;
      entry.value[1] += g;
      entry.value[2] += b;
      bins.set(key, entry);
    }
  }
  return Array.from(bins.values(), ({ count, value }) => ({ count, value: value.map((channel) => Math.round(channel / count)) as RGB }))
    .sort((a, b) => b.count - a.count);
}

const hex = (value: RGB) => `#${value.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
const difference = (frame: Uint8Array, i: number, other: Uint8Array | RGB, j = 0) =>
  Math.abs(frame[i] - other[j]) + Math.abs(frame[i + 1] - other[j + 1]) + Math.abs(frame[i + 2] - other[j + 2]);

function evidence(frames: Buffer[], background: RGB) {
  let changes = 0;
  let active = 0;
  let xSum = 0;
  let ySum = 0;
  let peak = 0;
  let changeX = 0;
  let changeY = 0;
  for (const [index, frame] of frames.entries()) {
    const previous = frames[index - 1];
    let frameChanges = 0;
    for (let i = 0; i < frame.length; i += 3) {
      const pixel = i / 3;
      if (previous && difference(frame, i, previous, i) > 105) {
        changes++;
        frameChanges++;
        changeX += pixel % WIDTH;
        changeY += Math.floor(pixel / WIDTH);
      }
      if (difference(frame, i, background) < 102) continue;
      active++;
      xSum += pixel % WIDTH;
      ySum += Math.floor(pixel / WIDTH);
    }
    peak = Math.max(peak, frameChanges);
  }
  const color = palette(frames)[0].value;
  const occupied = Math.round(100 * active / (frames.length * PIXELS));
  const change = frames.length > 1 ? Math.round(100 * changes / ((frames.length - 1) * PIXELS)) : null;
  const x = active ? xSum / active / WIDTH : 0.5;
  const y = active ? ySum / active / HEIGHT : 0.5;
  const position = (x: number, y: number) => `${y < .42 ? "위쪽" : y > .59 ? "아래쪽" : "가운데"}${x < .41 ? " 왼쪽" : x > .59 ? " 오른쪽" : ""}`;
  const focus = position(x, y);
  const spread = occupied >= 60 ? "화면에 시각 요소가 넓게 깔려요." : active ? `배경과 대비되는 요소는 주로 ${focus}에 있어요.` : "배경색이 화면 대부분을 차지해요.";
  const movement = changes ? `화면 변화는 주로 ${position(changeX / changes / WIDTH, changeY / changes / HEIGHT)}에 있고, 가장 크게 바뀐 순간에는 화면의 ${Math.round(100 * peak / PIXELS)}%가 달라져요.` : "연속 화면에 뚜렷한 변화가 없어요.";
  const summary = `${spread} 배경과 대비되는 영역은 화면의 약 ${occupied}%예요. ${movement}`;
  const visual: ReelVisual = occupied > 46 ? "cards" : x < .44 || x > .56 ? "screen" : (change ?? 0) > 4 ? "track" : "chart";
  return { background: hex(color), focus, occupied, change, summary, visual };
}

export function measureVisuals(pixels: Buffer, intervals: SceneInterval[]) {
  const frames = Array.from({ length: Math.floor(pixels.length / BYTES) }, (_, index) => pixels.subarray(index * BYTES, (index + 1) * BYTES));
  if (!frames.length) return null;
  const colors = palette(frames);
  const background = colors[0].value;
  const chroma = (value: RGB) => Math.max(...value) - Math.min(...value);
  const accent = colors.filter(({ count, value }) => count >= frames.length * PIXELS * .002 && chroma(value) >= 58 &&
    value.reduce((delta, channel, index) => delta + Math.abs(channel - background[index]), 0) >= 95)
    .sort((a, b) => Math.sqrt(b.count) * chroma(b.value) ** 2 - Math.sqrt(a.count) * chroma(a.value) ** 2)[0]?.value;
  const textColor = background[0] * .21 + background[1] * .72 + background[2] * .07 >= 141 ? "#17151E" : "#F8F7FF";
  return {
    background: hex(background), accent: accent ? hex(accent) : null, textColor,
    scenes: intervals.map(({ start, end }) => {
      const selection = frames.filter((_, index) => (index + .5) / FPS >= start && (index + .5) / FPS < end);
      return evidence(selection.length ? selection : [frames[Math.min(frames.length - 1, Math.floor((start + end) / 2 * FPS))]], background);
    }),
  };
}

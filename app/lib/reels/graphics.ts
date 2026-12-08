import type { ReelScene, ReelStyle, ReelVisual } from "./schema";

export const REEL_WIDTH = 720;
export const REEL_HEIGHT = 1280;
export const visualLabels: Record<ReelVisual, string> = {
  cards: "카드 모음", screen: "앱 화면", track: "움직이는 순서", chart: "막대 그래프",
};

type Shape = { x: number; y: number; width: number; height: number; radius: number; color: string };

function mix(base: string, tint: string, amount: number) {
  const channels = [1, 3, 5].map((offset) => {
    const left = parseInt(base.slice(offset, offset + 2), 16);
    const right = parseInt(tint.slice(offset, offset + 2), 16);
    return Math.round(left + (right - left) * amount).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function reelGraphic(visual: ReelVisual, position: ReelScene["textPosition"], style: ReelStyle) {
  const bounds = { top: [476, 578], center: [785, 320], bottom: [218, 582] }[position];
  const [top, height] = bounds;
  const shapes: Shape[] = [];
  const surface = mix(style.background, style.textColor, .1);
  const raised = mix(style.background, style.textColor, .19);
  const light = mix(style.background, style.accent, .3);
  const ink = mix(style.background, style.textColor, .62);
  const accent = style.accent;
  const box = (x: number, y: number, w: number, h: number, color: string, radius = 16) => {
    shapes.push({ x: Math.round(66 + x * 588), y: Math.round(top + y * height), width: Math.round(w * 588), height: Math.max(1, Math.round(h * height)), radius, color });
  };
  box(0, 0, 1, 1, surface, 38);
  box(.065, .07, .12, .028, accent);
  box(.82, .07, .11, .028, ink);
  if (visual === "cards") {
    for (let i = 0; i < 4; i++) {
      const x = .065 + (i % 2) * .455;
      const y = .19 + Math.floor(i / 2) * .343;
      box(x, y, .423, .303, i === 0 ? light : raised, 24);
      box(x + .04, y + .05, .098, .096, i === 0 ? accent : light, 13);
      box(x + .04, y + .184, .275, .019, ink);
      box(x + .04, y + .229, .19, .016, i === 0 ? accent : mix(surface, ink, .52));
    }
  } else if (visual === "screen") {
    box(.063, .192, .242, .64, raised, 23);
    box(.337, .192, .60, .64, light, 26);
    for (let i = 0; i < 5; i++) box(.095, .253 + i * .112, i === 1 ? .16 : .124, .034, i === 1 ? accent : ink);
    box(.396, .28, .466, .325, mix(surface, accent, .76), 24);
    box(.445, .353, .34, .093, mix(accent, style.background, .74), 12);
    box(.396, .665, .31, .034, ink);
    box(.396, .736, .207, .025, accent);
  } else if (visual === "track") {
    for (let i = 0; i < 3; i++) {
      const y = .19 + i * .225;
      box(.07, y, .86, .185, i === 1 ? light : raised, 24);
      box(.111, y + .043, .105, .093, i === 1 ? accent : light, 20);
      box(.27, y + .059, .46 - i * .08, .022, ink);
      box(.27, y + .117, .30 + i * .042, .015, i === 1 ? accent : ink);
    }
  } else {
    box(.075, .19, .85, .65, raised, 24);
    for (const y of [.32, .477, .634, .79]) box(.12, y, .76, .007, mix(surface, ink, .35));
    [.22, .33, .26, .49, .43, .55].forEach((size, index) => box(.145 + index * .118, .79 - size, .075, size, index === 5 ? accent : light, 14));
    box(.755, .24, .095, .023, accent);
  }
  box(.08, .918, .84, .014, raised);
  box(.08, .918, .15, .014, accent);
  const marker = shapes.pop()!;
  return { shapes, marker, travel: Math.round(.69 * 588) };
}

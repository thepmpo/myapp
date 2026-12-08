import { z } from "zod";

export const MAX_SCENES = 12;
export const MAX_SECONDS = 60;
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const sceneRoleSchema = z.enum(["hook", "body", "cta"]);
export const positionSchema = z.enum(["top", "center", "bottom"]);
export const motionSchema = z.enum(["none", "fade-in", "slide-up", "zoom-in"]);
export const transitionSchema = z.enum(["cut", "fade"]);
export const fontSchema = z.enum(["sans", "serif", "mono"]);
export const weightSchema = z.enum(["regular", "bold"]);
export const visualSchema = z.enum(["cards", "screen", "track", "chart"]);

const layoutRule = z.string().min(1).max(200);
const caption = z.string().max(100).regex(/^[^\p{Cc}]*$/u, "Text must be one line.");
const editableCaption = caption.trim().min(1);

export const styleSchema = z.strictObject({
  background: colorSchema,
  accent: colorSchema,
  textColor: colorSchema,
  font: fontSchema,
  weight: weightSchema,
  glow: z.boolean(),
  gradient: z.strictObject({ enabled: z.boolean(), to: colorSchema }),
  layoutRule,
});

const sceneLook = z.strictObject({
  composition: layoutRule,
  textPosition: positionSchema,
  motion: motionSchema,
  transition: transitionSchema,
  role: sceneRoleSchema,
  suggestedText: editableCaption,
});

export const visionOutputSchema = z.strictObject({
  style: styleSchema,
  scenes: z.array(sceneLook).min(1).max(MAX_SCENES),
});

export const sceneSchema = sceneLook.extend({
  id: z.number().int().min(1).max(MAX_SCENES),
  start: z.number().min(0).max(MAX_SECONDS),
  end: z.number().positive().max(MAX_SECONDS),
  visual: visualSchema.optional(),
  referenceFrame: z.boolean().optional(),
});

export const reelAttributesSchema = z.strictObject({
  version: z.literal(1),
  meta: z.strictObject({
    duration: z.number().positive().max(MAX_SECONDS),
    aspectRatio: z.string().regex(/^\d+:\d+$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    bpm: z.number().int().min(60).max(180).nullable(),
    cutTempo: z.strictObject({
      detection: z.enum(["hard-cuts", "visual-changes", "no-cuts"]),
      cutsPerMinute: z.number().nonnegative(),
      averageSceneSeconds: z.number().positive(),
    }),
  }),
  style: styleSchema,
  scenes: z.array(sceneSchema).min(1).max(MAX_SCENES),
}).refine(({ meta, scenes }) => scenes.every((scene, i) =>
  scene.id === i + 1 && scene.start === (i === 0 ? 0 : scenes[i - 1].end) && scene.end > scene.start
) && scenes[scenes.length - 1].end === meta.duration, "Scenes must cover the video in order.");

export const idSchema = z.uuid();

const sourcePathSchema = z.string().regex(/^[a-f0-9-]{36}\/inputs\/sources\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.mp4$/);
export const analyzeRequestSchema = z.union([
  z.strictObject({ url: z.string().trim().min(1).max(600) }),
  z.strictObject({ sourcePath: sourcePathSchema }),
]);

export const assetTypes = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
} as const;

export const assetRequestSchema = z.strictObject({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4"]),
  size: z.number().int().min(1).max(MAX_ASSET_BYTES),
  purpose: z.enum(["scene", "source"]).optional(),
}).refine(({ purpose, contentType }) => purpose !== "source" || contentType === "video/mp4");

const assetPath = z.string().regex(
  /^[a-f0-9-]{36}\/inputs\/[a-f0-9-]{36}\.(jpg|png|webp|mp4)$/,
);

const sceneEditSchema = z.strictObject({
  id: z.number().int().min(1).max(MAX_SCENES),
  text: editableCaption.optional(),
  asset: assetPath.nullable().optional(),
  textPosition: positionSchema.optional(),
  motion: motionSchema.optional(),
  transition: transitionSchema.optional(),
  visual: visualSchema.optional(),
});

const styleEditSchema = styleSchema.omit({ layoutRule: true }).partial();

export const renderRequestSchema = z.strictObject({
  text: editableCaption.optional(),
  style: styleEditSchema.optional(),
  scenes: z.array(sceneEditSchema).max(MAX_SCENES).optional(),
});

const renderSceneSchema = sceneSchema.omit({ suggestedText: true, referenceFrame: true }).extend({
  text: editableCaption,
  asset: assetPath.nullable(),
});

export const renderSpecSchema = z.strictObject({
  version: z.literal(1),
  duration: z.number().positive().max(MAX_SECONDS),
  style: styleSchema,
  scenes: z.array(renderSceneSchema).min(1).max(MAX_SCENES),
}).refine(({ duration, scenes }) => scenes.every((scene, i) =>
  scene.id === i + 1 && scene.start === (i === 0 ? 0 : scenes[i - 1].end) && scene.end > scene.start
) && scenes[scenes.length - 1].end === duration, "Scenes must cover the render in order.");

export type ReelAttributes = z.infer<typeof reelAttributesSchema>;
export type ReelStyle = z.infer<typeof styleSchema>;
export type ReelScene = z.infer<typeof sceneSchema>;
export type ReelVisual = z.infer<typeof visualSchema>;
export type RenderRequest = z.infer<typeof renderRequestSchema>;
export type RenderSpec = z.infer<typeof renderSpecSchema>;

export function normalizeReelUrl(input: string) {
  let url: URL;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== "https:" || url.port || url.username || url.password ||
      !["instagram.com", "www.instagram.com"].includes(url.hostname)) return null;
  const id = url.pathname.match(/^\/reel\/([A-Za-z0-9_-]{5,32})\/?$/)?.[1];
  return id ? { id, url: `https://www.instagram.com/reel/${id}/` } : null;
}

export function ownsAsset(owner: string, path: string) {
  return assetPath.safeParse(path).success && path.startsWith(`${owner}/inputs/`);
}

export function ownsSource(owner: string, path: string) {
  return path.startsWith(`${owner}/inputs/sources/`) && sourcePathSchema.safeParse(path).success;
}

export function makeRenderSpec(attributes: ReelAttributes, request: RenderRequest, owner: string): RenderSpec | null {
  const edits = new Map(request.scenes?.map((scene) => [scene.id, scene]));
  if (edits.size !== (request.scenes?.length ?? 0) ||
      [...edits.values()].some(({ id, asset }) =>
        !attributes.scenes.some((scene) => scene.id === id) || (asset && !ownsAsset(owner, asset))
      )) return null;

  return renderSpecSchema.parse({
    version: 1,
    duration: attributes.meta.duration,
    style: { ...attributes.style, ...request.style },
    scenes: attributes.scenes.map((scene, i) => {
      const edit = edits.get(scene.id);
      return {
        id: scene.id, start: scene.start, end: scene.end, composition: scene.composition, role: scene.role,
        textPosition: edit?.textPosition ?? scene.textPosition,
        motion: edit?.motion ?? scene.motion,
        transition: edit?.transition ?? scene.transition,
        visual: edit?.visual ?? scene.visual ?? visualSchema.options[i % visualSchema.options.length],
        text: edit?.text ?? (i === 0 ? request.text : undefined) ?? scene.suggestedText,
        asset: edit?.asset ?? null,
      };
    }),
  });
}

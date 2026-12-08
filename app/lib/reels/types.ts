import type { ReelAttributes } from "./schema";

export type ReelStatus = "queued" | "processing" | "ready" | "failed";
export type TemplateRecord = {
  id: string;
  source_url: string;
  status: ReelStatus;
  attributes: ReelAttributes | null;
  error_code: string | null;
  created_at: string;
  updated_at: string;
};
export type RenderRecord = {
  id: string;
  template_id: string;
  status: ReelStatus;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  downloadUrl?: string;
};
export const REEL_MEDIA_BUCKET = "reel-template-media";

export function reelReferenceFramePath(owner: string, templateId: string, sceneId: number) {
  return `${owner}/references/${templateId}/${sceneId}.jpg`;
}

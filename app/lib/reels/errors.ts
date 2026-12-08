const messages: Record<string, string> = {
  analysis_limit: "새 릴스는 24시간에 최대 3개까지 정리할 수 있어요.",
  render_limit: "새 영상은 24시간에 최대 12개까지 만들 수 있어요.",
  upload_limit: "파일은 24시간에 최대 24개까지 올릴 수 있어요.",
  template_not_ready: "장면 정리가 끝난 뒤 영상을 만들 수 있어요.",
  download_failed: "인스타그램에서 영상을 받지 못했어요. 릴스 자료에서 MP4 원본을 직접 올려주세요.",
  invalid_source_upload: "올린 원본을 찾을 수 없어요. MP4 파일을 다시 올려주세요.",
  invalid_video: "60초 이하인 동영상만 정리할 수 있어요.",
  model_failed: "화면을 정리하는 서비스에 문제가 생겼어요.",
  invalid_model_output: "정리 결과를 읽을 수 없었어요.",
  invalid_asset: "교체한 사진이나 영상을 읽을 수 없었어요.",
  render_failed: "영상을 만들지 못했어요.",
  worker_timeout: "처리 시간이 너무 길어 작업이 중단됐어요.",
};
export function reelError(code: string | null) {
  return (code ? messages[code] : undefined) ?? "잠시 후 다시 확인해 주세요.";
}

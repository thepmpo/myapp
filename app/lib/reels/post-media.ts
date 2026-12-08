const attachmentPattern = /^pmpo-reel:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function reelPostAttachment(jobId: string) {
  return `pmpo-reel:${jobId}`;
}

export function reelPostJobId(attachment: string | null | undefined) {
  return attachment?.match(attachmentPattern)?.[1] ?? null;
}

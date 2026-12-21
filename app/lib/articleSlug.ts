export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type ArticleAddress = { id: number; title: string; slug?: string | null };

export function articlePath(article: ArticleAddress): string {
  const titleSlug = slugifyTitle(article.title);
  const slug = article.slug || (titleSlug ? `${article.id}-${titleSlug}` : `${article.id}`);
  return `/insights/${encodeURIComponent(slug)}`;
}

export function parseArticleId(slugParam: string): number | null {
  const match = slugParam.match(/^(-?\d+)(?:-|$)/);
  const id = Number(match?.[1]);
  return Number.isSafeInteger(id) ? id : null;
}

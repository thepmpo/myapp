import { cache } from "react";
import type { HomeArticle } from "@/app/components/home/types";
import { parseArticleId } from "./articleSlug";
import { supabase } from "./supabase";

type ArticleIndexEntry = Pick<HomeArticle, "id" | "title" | "slug" | "category" | "created_at" | "updated_at">;
const legacyColumns = "id,title,category,created_at";
const missingColumn = (code: string) => code === "42703" || code === "PGRST204";

export const getPublishedArticle = cache(async (slugParam: string): Promise<HomeArticle | null> => {
  let slug: string;
  try {
    slug = decodeURIComponent(slugParam);
  } catch {
    return null;
  }
  if (!slug || /[\/\\]/.test(slug)) return null;

  const id = parseArticleId(slug);
  const query = supabase.from("articles").select("*");
  const { data, error } = await (id === null ? query.eq("slug", slug) : query.eq("id", id)).maybeSingle();
  // Older installations can still serve their existing numeric article URLs.
  if (error && !missingColumn(error.code)) throw error;
  return data as HomeArticle | null;
});

// Every row in articles is public. Page by ID so the API's fixed row limit doesn't truncate the sitemap.
export async function getPublishedArticleIndex(): Promise<ArticleIndexEntry[]> {
  const entries: ArticleIndexEntry[] = [];
  let columns = `${legacyColumns},slug,updated_at`;
  let after: number | undefined;

  for (;;) {
    let query = supabase.from("articles").select(columns).order("id").limit(500);
    if (after !== undefined) query = query.gt("id", after);
    const { data, error } = await query;
    if (error && columns !== legacyColumns && missingColumn(error.code)) {
      columns = legacyColumns;
      continue;
    }
    if (error) throw error;
    const page = data as unknown as ArticleIndexEntry[];
    if (!page.length) return entries;
    entries.push(...page);
    after = page[page.length - 1].id;
  }
}

import type { MetadataRoute } from "next";
import { articlePath } from "@/app/lib/articleSlug";
import { getPublishedArticleIndex } from "@/app/lib/publishedArticles";
import { SITE_HOME_URL, SITE_URL } from "@/app/lib/siteMetadata";

export const dynamic = "force-dynamic";

// Circle 개별 게시글은 로그인해야 볼 수 있어 sitemap에서 제외(IA상 로그인 필요 페이지는
// 검색엔진 노출 대상이 아님). articles 테이블엔 비공개 상태 컬럼이 없어(Insights는 전체
// 공개 정책) 전체 아티클을 그대로 포함하면 됨.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: SITE_HOME_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/circle`, changeFrequency: "hourly", priority: 0.8 },
    { url: `${SITE_URL}/insights/product`, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE_URL}/insights/trend`, changeFrequency: "daily", priority: 0.7 },
    { url: `${SITE_URL}/insights/ai`, changeFrequency: "daily", priority: 0.7 },
  ];

  const articles = await getPublishedArticleIndex();

  const articleRoutes: MetadataRoute.Sitemap = articles.map((article) => ({
    url: `${SITE_URL}${articlePath(article)}`,
    lastModified: new Date(article.updated_at ?? article.created_at),
    changeFrequency: "weekly",
    priority: 0.6,
  }));

  return [...staticRoutes, ...articleRoutes];
}

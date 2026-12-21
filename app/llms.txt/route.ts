import { articlePath } from "@/app/lib/articleSlug";
import { getPublishedArticleIndex } from "@/app/lib/publishedArticles";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/app/lib/siteMetadata";

export const dynamic = "force-dynamic";

export async function GET() {
  const articles = await getPublishedArticleIndex();
  const recentAi = articles.filter((article) => article.category === "ai")
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id)
    .slice(0, 6);

  const lines = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    "## 주요 카테고리",
    "",
    `- [AI](${SITE_URL}/insights/ai): 프롬프트, AI 도구, 업무 자동화 실무 가이드`,
    `- [Trends](${SITE_URL}/insights/trend): AI와 프로덕트의 변화와 사례`,
    `- [Product](${SITE_URL}/insights/product): PM·PO가 써 본 서비스와 도구`,
    "",
    "## 최신 AI 글",
    "",
    ...recentAi.map((article) => {
      const label = article.title.replace(/\s+/g, " ").trim().replace(/[\\\[\]]/g, "\\$&");
      return `- [${label}](${SITE_URL}${articlePath(article)})`;
    }),
  ];

  return new Response(`${lines.join("\n")}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

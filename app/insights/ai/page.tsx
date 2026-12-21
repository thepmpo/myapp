import AiLandingPage from "../_components/AiLandingPage";
import { websiteMetadata } from "@/app/lib/siteMetadata";
import { supabase } from "@/app/lib/supabase";
import type { HomeArticle } from "@/app/components/home/types";

export const dynamic = "force-dynamic";

export const metadata = websiteMetadata(
  "AI 실무 가이드와 도구 | The PMPO",
  "프롬프트 작성부터 AI 도구 선택, 에이전트와 업무 자동화까지. AI 실무에 적용할 방법과 최신 AI 트렌드를 소개합니다.",
  "/insights/ai",
);

export default async function InsightsAiPage() {
  const { data } = await supabase.from("articles").select("*").eq("category", "ai").order("id", { ascending: false }).limit(13);
  return <AiLandingPage initialArticles={(data ?? []) as HomeArticle[]} />;
}

import TrendLandingPage from "../_components/TrendLandingPage";
import { websiteMetadata } from "@/app/lib/siteMetadata";

export const metadata = websiteMetadata(
  "AI·프로덕트 트렌드 | The PMPO",
  "최신 AI와 프로덕트 트렌드를 실제 서비스 사례로 읽습니다. 기술과 시장의 변화가 PM·PO의 업무와 도구 선택에 어떤 영향을 주는지 살펴봅니다.",
  "/insights/trend",
);

export default function InsightsTrendPage() {
  return <TrendLandingPage />;
}

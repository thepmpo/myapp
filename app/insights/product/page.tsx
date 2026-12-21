import ProductListPage from "../_components/ProductListPage";
import { websiteMetadata } from "@/app/lib/siteMetadata";

export const metadata = websiteMetadata(
  "프로덕트 사례와 AI 도구 | The PMPO",
  "PM과 PO가 직접 만들고 써 본 프로덕트와 AI 실무 도구를 소개합니다. 팀의 문제에 맞는 서비스와 활용 사례를 찾아보세요.",
  "/insights/product",
);

export default function InsightsProductPage() {
  return <ProductListPage />;
}

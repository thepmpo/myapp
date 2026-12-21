// Trends 랜딩 레이아웃을 미리 볼 수 있도록 채운 더미 콘텐츠.
// 해당 카테고리에 실제 글이 1건이라도 발행되면 자동으로 사라지고 실제 데이터로 대체됨
// (app/insights/_components/TrendLandingPage.tsx 참고).
import type { HomeArticle } from "@/app/components/home/types";

export const TREND_FALLBACK_ARTICLES: HomeArticle[] = [
  {
    id: -301,
    title: "2026년 하반기, PM이 주목해야 할 프로덕트 트렌드 5가지",
    content:
      "고객 경험 자동화, 데이터 기반 의사결정, 조직 간 협업 방식의 변화까지 — 올해 하반기 PM/PO가 놓치지 말아야 할 흐름을 정리했습니다.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-06T09:00:00.000Z",
  },
  {
    id: -302,
    title: "구독 모델에서 사용량 기반 과금으로, 왜 옮겨가는가",
    content: "SaaS 업계 전반에서 나타나는 과금 모델 전환의 배경과 프로덕트 설계에 주는 시사점을 살펴봅니다.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-05T09:00:00.000Z",
  },
  {
    id: -303,
    title: "국내 PM 채용 시장, 올해는 무엇이 달라졌나",
    content: "채용 공고 데이터로 본 PM 직무의 요구 역량 변화와 주니어 PM이 준비해야 할 것들.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-04T09:00:00.000Z",
  },
  {
    id: -304,
    title: "리테일 앱들이 다시 커뮤니티 기능에 투자하는 이유",
    content: "이커머스 프로덕트 안에서 커뮤니티가 리텐션 지표에 미치는 영향을 사례 중심으로 짚어봅니다.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-03T09:00:00.000Z",
  },
  {
    id: -305,
    title: "숏폼 콘텐츠 다음은 무엇일까 — 다음 세대 인터랙션 예측",
    content: "짧고 빠른 소비 패턴 이후 등장할 새로운 콘텐츠 상호작용 방식에 대한 전망.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-02T09:00:00.000Z",
  },
  {
    id: -306,
    title: "B2B SaaS 온보딩, 5초 안에 승부가 난다",
    content: "가입 직후 이탈을 줄이는 온보딩 설계 원칙을 실제 프로덕트 사례와 함께 소개합니다.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-08-01T09:00:00.000Z",
  },
  {
    id: -307,
    title: "프로덕트 조직의 리모트 협업, 무엇이 남고 무엇이 사라졌나",
    content: "재택·하이브리드 근무가 정착된 이후 프로덕트팀의 협업 방식이 어떻게 재편되고 있는지 살펴봅니다.",
    category: "trend",
    author: "The PMPO",
    author_id: "fallback",
    image_url: null,
    created_at: "2026-07-31T09:00:00.000Z",
  },
];

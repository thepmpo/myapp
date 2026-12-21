"use client";

import { useState } from "react";
import Link from "next/link";
import { CATEGORY_LABELS } from "@/app/lib/insightsCategories";
import { useCategoryArticles } from "./useCategoryArticles";
import { useSubcategories } from "./useSubcategories";
import type { HomeArticle } from "@/app/components/home/types";
import CategoryHeroStagger from "./CategoryHeroStagger";
import CategoryCardRow from "./CategoryCardRow";
import CategoryArticleList from "./CategoryArticleList";

const TOP_SLOT_COUNT = 6; // 히어로 2 + 카드로우 4

export default function AiLandingPage({ initialArticles }: { initialArticles: HomeArticle[] }) {
  const { articles, nicknames, commentCounts, likeCounts, isAdmin } = useCategoryArticles("ai", initialArticles);
  const { subcategories } = useSubcategories("ai");
  const [selectedSubcategory, setSelectedSubcategory] = useState<number | null>(null);

  const isFiltering = selectedSubcategory !== null;
  const displayArticles = isFiltering
    ? articles.filter((a) => a.subcategory_id === selectedSubcategory)
    : articles;

  const restArticles = displayArticles.slice(TOP_SLOT_COUNT);

  return (
    <>
      {/* 상단(제목/필터/히어로/카드로우)은 원래 폭(1320px) 그대로 유지 */}
      <div className="max-w-[1320px] mx-auto px-5 sm:px-8 xl:pl-24">
        <div className="flex items-center justify-between pt-[66px] mb-2">
          <h1 className="text-2xl font-bold text-ink">{CATEGORY_LABELS.ai}</h1>

          {isAdmin && (
            <Link
              href="/admin/insights/new"
              className="px-3 py-1.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover"
            >
              + 새 글 작성
            </Link>
          )}
        </div>

        {subcategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-4 mb-6">
            <button
              type="button"
              onClick={() => setSelectedSubcategory(null)}
              className={`text-xs font-medium cursor-pointer underline-offset-4 ${
                !isFiltering ? "text-accent underline" : "text-ink-soft hover:text-ink"
              }`}
            >
              전체
            </button>
            {subcategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSelectedSubcategory(sub.id)}
                className={`text-xs font-medium cursor-pointer underline-offset-4 ${
                  selectedSubcategory === sub.id ? "text-accent underline" : "text-ink-soft hover:text-ink"
                }`}
              >
                {sub.name}
              </button>
            ))}
          </div>
        )}

        {displayArticles.length === 0 ? (
          <p className="py-16 text-center text-sm text-ink-soft">{isFiltering ? "이 세부 카테고리엔 아직 글이 없어요." : "아직 발행된 AI 글이 없어요."}</p>
        ) : (
          <>
            <CategoryHeroStagger articles={displayArticles.slice(0, 2)} />
            <CategoryCardRow articles={displayArticles.slice(2, TOP_SLOT_COUNT)} />
          </>
        )}
      </div>

      {/* 일반 글 목록만 Circle 목록과 동일한 879px 폭 — 계산 근거는 CategoryArticleList 사용부 참고
          (Circle의 max-w-[1320px] 컨테이너를 grid-cols-[minmax(0,1fr)_1px_360px] gap-x-10(40px)으로
          나눴을 때 본문 칼럼 실제 폭 = 1320 - 360 - 1 - 80 = 879px). 좌측 패딩(px-5 sm:px-8 xl:pl-24)은
          위 상단 컨테이너와 동일하게 둬서 좌측 정렬선은 그대로 맞춤. */}
      {restArticles.length > 0 && (
        // mx-auto를 안 쓰는 이유: 상단 컨테이너가 이 폭보다 넓게 렌더링될 때(즉 879px 캡에 걸릴 때)
        // mx-auto를 쓰면 남는 공간만큼 가운데 정렬되면서 좌측이 상단 히어로와 안 맞게 밀림 —
        // 좌측 정렬선을 상단과 맞추려면 왼쪽에 붙여야 함(오른쪽에만 여백이 남는 형태).
        <div className="max-w-[879px] px-5 sm:px-8 xl:pl-24">
          <CategoryArticleList
            articles={restArticles}
            nicknames={nicknames}
            commentCounts={commentCounts}
            likeCounts={likeCounts}
          />
        </div>
      )}
    </>
  );
}

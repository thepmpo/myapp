import type { Metadata } from "next";

export const SITE_NAME = "The PMPO";
export const SITE_URL = "https://thepmpo.com";
// 메인(루트) 주소는 끝 슬래시를 포함한 https://thepmpo.com/ 으로 통일한다.
// (하위 경로는 /insights/ai 처럼 슬래시 없이 유지)
export const SITE_HOME_URL = `${SITE_URL}/`;
export const SITE_DESCRIPTION = "AI 실무에 바로 적용할 방법, 최신 AI 트렌드와 도구 정보를 프로덕트 사례와 함께 전합니다.";
export const EDITORIAL_AUTHOR = "김상현";
export const DEFAULT_SOCIAL_IMAGE = `${SITE_URL}/og`;

export const organization = {
  "@type": "Organization",
  "@id": `${SITE_URL}/#organization`,
  name: SITE_NAME,
  url: SITE_HOME_URL,
};

export function websiteMetadata(title: string, description: string, path: string): Metadata {
  const url = new URL(path, SITE_URL).href;
  const isHome = url === SITE_HOME_URL;
  return {
    title,
    description,
    // Next.js 메타데이터는 루트(/) URL의 canonical·og:url에서 끝 슬래시를 떼고 origin만 출력한다.
    // 그래서 홈의 canonical·og:url은 app/page.tsx에서 SITE_HOME_URL 그대로 직접 렌더링한다.
    ...(isHome ? {} : { alternates: { canonical: url } }),
    openGraph: {
      type: "website",
      ...(isHome ? {} : { url }),
      title,
      description,
      siteName: SITE_NAME,
      locale: "ko_KR",
      images: [DEFAULT_SOCIAL_IMAGE],
    },
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_SOCIAL_IMAGE] },
  };
}

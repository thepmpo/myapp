import type { Metadata } from "next";

export const SITE_NAME = "The PMPO";
export const SITE_URL = "https://thepmpo.com";
export const SITE_DESCRIPTION = "AI 실무에 바로 적용할 방법, 최신 AI 트렌드와 도구 정보를 프로덕트 사례와 함께 전합니다.";
export const EDITORIAL_AUTHOR = "김상현";
export const DEFAULT_SOCIAL_IMAGE = `${SITE_URL}/og`;

export const organization = {
  "@type": "Organization",
  "@id": `${SITE_URL}/#organization`,
  name: SITE_NAME,
  url: SITE_URL,
};

export function websiteMetadata(title: string, description: string, path: string): Metadata {
  const url = new URL(path, SITE_URL).href;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", url, title, description, siteName: SITE_NAME, locale: "ko_KR", images: [DEFAULT_SOCIAL_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_SOCIAL_IMAGE] },
  };
}

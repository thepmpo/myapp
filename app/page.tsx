import EditorialHome from "@/app/components/home/EditorialHome";
import JsonLd from "@/app/components/JsonLd";
import { organization, SITE_DESCRIPTION, SITE_HOME_URL, SITE_NAME, SITE_URL, websiteMetadata } from "@/app/lib/siteMetadata";

export const metadata = websiteMetadata(`AI 실무·트렌드·도구 정보 | ${SITE_NAME}`, SITE_DESCRIPTION, "/");

export default function HomePage() {
  return (
    <>
      {/* Next.js metadata는 루트 경로의 끝 슬래시를 떼어내므로, 홈 canonical·og:url은 끝 슬래시를 포함해 직접 렌더링한다. */}
      <link rel="canonical" href={SITE_HOME_URL} />
      <meta property="og:url" content={SITE_HOME_URL} />
      <JsonLd data={{
        "@context": "https://schema.org",
        "@graph": [organization, {
          "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_HOME_URL,
          description: SITE_DESCRIPTION, inLanguage: "ko", publisher: { "@id": organization["@id"] },
        }],
      }} />
      <EditorialHome />
    </>
  );
}

import EditorialHome from "@/app/components/home/EditorialHome";
import JsonLd from "@/app/components/JsonLd";
import { organization, SITE_DESCRIPTION, SITE_NAME, SITE_URL, websiteMetadata } from "@/app/lib/siteMetadata";

export const metadata = websiteMetadata(`AI 실무·트렌드·도구 정보 | ${SITE_NAME}`, SITE_DESCRIPTION, "/");

export default function HomePage() {
  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org",
        "@graph": [organization, {
          "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_URL,
          description: SITE_DESCRIPTION, inLanguage: "ko", publisher: { "@id": organization["@id"] },
        }],
      }} />
      <EditorialHome />
    </>
  );
}

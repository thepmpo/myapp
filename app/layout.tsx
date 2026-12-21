import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import AppShell from "@/app/components/AppShell";
import GoogleAnalytics from "@/app/components/GoogleAnalytics";
import { WorkspaceDataProvider } from "@/app/components/home/WorkspaceDataContext";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/app/lib/siteMetadata";
import "./globals.css";

const notoSansKR = Noto_Sans_KR({
  variable: "--font-noto-sans-kr",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  verification: {
    google: "S18jlc1bMJWz2Z31adfPotCE1LodaAx9gJe6DaFNH3k",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={`${notoSansKR.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-paper text-ink">
        <WorkspaceDataProvider>
          <GoogleAnalytics />
          <AppShell>{children}</AppShell>
        </WorkspaceDataProvider>
      </body>
    </html>
  );
}

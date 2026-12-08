import type { Metadata } from "next";
import ReelAccess from "./reel-access";

export const metadata: Metadata = {
  title: "릴스 만들기 | The PMPO 관리자",
  robots: { index: false, follow: false },
};

export default function ReelStudioLayout({ children }: { children: React.ReactNode }) {
  return <ReelAccess><div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-8">{children}</div></ReelAccess>;
}

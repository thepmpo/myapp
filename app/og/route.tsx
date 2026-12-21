import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/app/lib/siteMetadata";

export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(
    <div style={{
      width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center",
      background: "#211c30", color: "#fff8ee", padding: "96px", borderLeft: "22px solid #eab091",
    }}>
      <div style={{ fontSize: 36, color: "#eab091", letterSpacing: 5 }}>AI · PRODUCT · TRENDS</div>
      <div style={{ fontSize: 120, fontWeight: 700, letterSpacing: -6 }}>{SITE_NAME}</div>
    </div>,
    { width: 1200, height: 630 },
  );
}

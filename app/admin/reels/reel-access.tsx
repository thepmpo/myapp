"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readableError, reelRequest } from "@/app/lib/reels/client";
import { supabase } from "@/app/lib/supabase";

export default function ReelAccess({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<"checking" | "allowed" | "denied">("checking");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void reelRequest("/access", { signal: controller.signal }).then(() => {
      if (!controller.signal.aborted) setStatus("allowed");
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setMessage(readableError(error));
      setStatus("denied");
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        controller.abort();
        setMessage("다시 로그인해 주세요.");
        setStatus("denied");
      }
    });
    return () => { controller.abort(); subscription.unsubscribe(); };
  }, []);

  if (status === "checking") return <p className="p-5 text-sm text-ink-soft">접근 권한을 확인하는 중이에요.</p>;
  if (status === "denied") return <p className="p-5 text-sm text-ink-soft">{message} <Link href="/admin" className="underline">관리자로 돌아가기</Link></p>;
  return children;
}

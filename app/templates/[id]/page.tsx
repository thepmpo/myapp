import { notFound, redirect } from "next/navigation";
import { idSchema } from "@/app/lib/reels/schema";

export default async function OldReelPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  redirect(`/admin/reels/${id}`);
}

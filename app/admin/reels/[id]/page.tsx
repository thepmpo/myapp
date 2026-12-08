import { notFound } from "next/navigation";
import { idSchema } from "@/app/lib/reels/schema";
import TemplateView from "./template-view";

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  return <TemplateView id={id} />;
}

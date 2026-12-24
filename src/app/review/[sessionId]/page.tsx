import type { Metadata } from "next";

import { ReviewPage } from "@/components/review/review-page";

export const metadata: Metadata = { title: "Review" };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ ply?: string | string[] }>;
}) {
  const [{ sessionId }, { ply }] = await Promise.all([params, searchParams]);
  return (
    <ReviewPage
      sessionId={sessionId}
      initialPly={/^\d{1,4}$/.test(String(ply)) ? Number(ply) : 0}
    />
  );
}

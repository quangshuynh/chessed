import type { Metadata } from "next";

import { PracticePage } from "@/components/practice/practice-page";

export const metadata: Metadata = { title: "Practice" };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ side?: string | string[] }>;
}) {
  const [{ gameId }, { side }] = await Promise.all([params, searchParams]);
  return (
    <PracticePage
      gameId={gameId}
      side={side === "white" || side === "black" ? side : undefined}
    />
  );
}

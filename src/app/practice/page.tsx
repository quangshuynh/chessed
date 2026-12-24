import type { Metadata } from "next";

import { PracticeOverview } from "@/components/practice/practice-overview";

export const metadata: Metadata = { title: "Practice" };

export default function Page() {
  return <PracticeOverview />;
}

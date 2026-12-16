import { Suspense } from "react";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { PlayerPage } from "@/components/layout/pages-by-view";

export default function Players() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlayerPage />
    </Suspense>
  );
}

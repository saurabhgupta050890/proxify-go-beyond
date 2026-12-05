import { Suspense } from "react";

import { PathDetail } from "@/components/paths/path-detail";
import { Skeleton } from "@/components/ui/skeleton";

async function PathDetailLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PathDetail id={id} />;
}

export default function LearningPathDetailPage({
  params,
}: PageProps<"/paths/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-6">
          <Skeleton className="h-8 w-40 rounded-lg" />
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <PathDetailLoader params={params} />
    </Suspense>
  );
}

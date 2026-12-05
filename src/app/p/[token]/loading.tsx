import { Skeleton, SkeletonRegion, SkeletonRows } from '@/components/ui/Skeleton';

export default function LoadingSharedPage() {
  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10 dark:bg-slate-950">
      <div className="mx-auto max-w-3xl space-y-6">
        <SkeletonRegion label="Loading shared page" className="flex flex-col gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-56 max-w-full" />
          <Skeleton className="h-4 w-3/4" />
        </SkeletonRegion>
        <SkeletonRows label="Loading shared content" className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" rowClassName="h-14" />
      </div>
    </main>
  );
}

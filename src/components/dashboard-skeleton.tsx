import { Skeleton, SkeletonRegion, SkeletonRows, StatCardSkeleton } from '@/components/ui/Skeleton';

export function DashboardSkeleton({ label = 'Loading workspace' }: { label?: string }) {
  return (
    <SkeletonRegion label={label} className="flex h-[100dvh] w-full overflow-hidden bg-white dark:bg-slate-950">
      <div className="hidden w-[236px] shrink-0 flex-col gap-5 border-r border-slate-200 p-4 md:flex dark:border-slate-800">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-10 w-full" />
        <div className="flex flex-col gap-4">
          {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-5 w-3/4" />)}
        </div>
        <Skeleton className="mt-auto h-9 w-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 shrink-0 items-center justify-center border-b border-slate-200 px-4 dark:border-slate-800">
          <Skeleton className="h-8 w-full max-w-80" />
        </div>
        <div className="flex-1 space-y-5 overflow-hidden p-4 md:p-8">
          <Skeleton className="h-32 w-full rounded-xl md:h-52" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => <StatCardSkeleton key={index} />)}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-60 rounded-xl lg:col-span-2" />
            <Skeleton className="h-60 rounded-xl" />
          </div>
        </div>
        <div className="flex h-14 shrink-0 items-center justify-around border-t border-slate-200 md:hidden dark:border-slate-800">
          {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="size-7" />)}
        </div>
      </div>
    </SkeletonRegion>
  );
}

export function ModuleSkeleton() {
  return (
    <div className="flex-1 space-y-5 p-4 md:p-6">
      <Skeleton className="h-7 w-40" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <StatCardSkeleton key={index} />)}
      </div>
      <SkeletonRows label="Loading module" rowClassName="h-12" />
    </div>
  );
}

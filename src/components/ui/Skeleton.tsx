import * as React from "react"
import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-md bg-skeleton dark:bg-slate-700/70 motion-safe:animate-pulse motion-safe:[animation-iteration-count:1]", className)}
      {...props}
    />
  )
}

export function SkeletonRegion({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" className={className}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="contents">{children}</div>
    </div>
  );
}

export function SkeletonRows({
  label,
  rows = 4,
  className,
  rowClassName,
}: {
  label: string;
  rows?: number;
  className?: string;
  rowClassName?: string;
}) {
  return (
    <SkeletonRegion label={label} className={cn("flex flex-col gap-2", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className={cn("h-10 rounded-lg", rowClassName)} />
      ))}
    </SkeletonRegion>
  );
}

export function FormSkeleton({ label, fields = 3, className }: { label: string; fields?: number; className?: string }) {
  return (
    <SkeletonRegion label={label} className={cn("flex w-full flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900", className)}>
      <Skeleton className="mx-auto mb-2 h-6 w-40 max-w-full" />
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
      ))}
      <Skeleton className="mt-2 h-10 w-full rounded-lg" />
    </SkeletonRegion>
  );
}

export function TaskRowSkeleton() {
  return (
    <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[#F3F4F6]">
      <div className="flex-1 min-w-0 space-y-1.5">
        <Skeleton className="h-4 rounded w-2/3" />
        <Skeleton className="h-3 rounded w-20" />
      </div>
      <div className="w-32 hidden md:block">
        <Skeleton className="h-3.5 rounded w-24" />
      </div>
      <div className="w-28 hidden md:block">
        <Skeleton className="h-5 rounded-full w-20" />
      </div>
      <div className="w-24 hidden md:block">
        <Skeleton className="h-3.5 rounded w-16" />
      </div>
      <div className="w-28 hidden md:flex items-center gap-2">
        <Skeleton className="w-6 h-6 rounded-full shrink-0" />
        <Skeleton className="h-3.5 rounded w-14" />
      </div>
      <div className="w-28 hidden md:block">
        <Skeleton className="h-3.5 rounded w-20" />
      </div>
      <div className="w-16 hidden md:block">
        <Skeleton className="h-3.5 rounded w-8" />
      </div>
      <div className="w-20 hidden md:flex justify-end gap-1.5">
        <Skeleton className="w-7 h-7 rounded" />
        <Skeleton className="w-7 h-7 rounded" />
      </div>
    </div>
  );
}

export function KanbanCardSkeleton() {
  return (
    <div className="bg-white border border-[#E5E7EB] dark:bg-slate-900 dark:border-slate-800 rounded-xl p-4 mb-2.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3 rounded w-16" />
        <Skeleton className="h-3 rounded w-12" />
      </div>
      <Skeleton className="h-4 rounded w-5/6" />
      <Skeleton className="h-3 rounded w-1/2" />
      <div className="pt-2 border-t border-[#F3F4F6] flex items-center justify-between">
        <Skeleton className="w-5 h-5 rounded-full" />
        <Skeleton className="h-3 rounded w-14" />
      </div>
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="bg-white border border-[#E5E7EB] dark:bg-slate-900 dark:border-slate-800 rounded-xl p-5 flex items-start gap-4">
      <Skeleton className="w-10 h-10 rounded-lg shrink-0" />
      <div className="flex-1 min-w-0 space-y-2">
        <Skeleton className="h-7 rounded w-16" />
        <Skeleton className="h-3.5 rounded w-28" />
        <Skeleton className="h-2.5 rounded w-20" />
      </div>
    </div>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="bg-white border border-[#E5E7EB] dark:bg-slate-900 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Skeleton className="w-9 h-9 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 rounded w-32" />
            <Skeleton className="h-3 rounded w-20" />
          </div>
        </div>
        <Skeleton className="h-5 rounded-full w-16" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-3 rounded w-full" />
        <Skeleton className="h-3 rounded w-3/4" />
      </div>
      <div className="space-y-1 pt-2">
        <div className="flex justify-between">
          <Skeleton className="h-3 rounded w-12" />
          <Skeleton className="h-3 rounded w-8" />
        </div>
        <Skeleton className="h-1.5 rounded-full w-full" />
      </div>
    </div>
  );
}

export { Skeleton }

import Skeleton, { SkeletonText } from "@/components/ui/Skeleton";

export default function ActSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-4 w-40" />
      <div className="flex gap-2">
        <Skeleton className="h-5 w-20 rounded-[3px]" />
        <Skeleton className="h-5 w-20 rounded-[3px]" />
      </div>
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-24 w-full rounded-[4px]" />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[20rem_1fr]">
        <SkeletonText lines={10} className="hidden lg:flex" />
        <div className="flex flex-col gap-6">
          <SkeletonText lines={5} />
          <SkeletonText lines={4} />
          <SkeletonText lines={6} />
        </div>
      </div>
    </div>
  );
}

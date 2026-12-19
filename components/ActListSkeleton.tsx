import Skeleton from "./ui/Skeleton";

export default function ActListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul aria-hidden className="border-border flex flex-col border-t">
      {Array.from({ length: rows }, (_, i) => (
        <li
          key={i}
          className="border-border grid grid-cols-1 gap-x-6 gap-y-2 border-b py-4 sm:grid-cols-[7.5rem_1fr]"
        >
          <Skeleton className="h-4 w-20" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </li>
      ))}
    </ul>
  );
}

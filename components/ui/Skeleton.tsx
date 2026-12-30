import { cn } from './cn';

export default function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton h-3', className)} aria-hidden />;
}

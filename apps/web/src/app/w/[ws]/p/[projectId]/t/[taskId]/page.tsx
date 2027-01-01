"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { TaskBody } from "@/components/task-drawer";
import { ErrorState, Page, Skeleton } from "@/components/ui";
import { useWsQuery } from "@/lib/queries";
import type { TaskDetail } from "@/lib/types";

export default function TaskPage() {
  const { ws, projectId, taskId } = useParams<{ ws: string; projectId: string; taskId: string }>();
  const router = useRouter();
  const task = useWsQuery<TaskDetail>(["task", taskId], `/tasks/${taskId}`, { offline: true });
  return (
    <Page
      title={
        <>
          <Link href={`/w/${ws}/p/${projectId}`} className="text-muted hover:underline">
            Project
          </Link>{" "}
          / {task.data?.key ?? "Task"}
        </>
      }
    >
      {task.isPending ? (
        <Skeleton />
      ) : task.data ? (
        <div className="mx-auto max-w-5xl">
          <TaskBody task={task.data} onClose={() => router.push(`/w/${ws}/p/${projectId}`)} />
        </div>
      ) : (
        <ErrorState error={task.error} />
      )}
    </Page>
  );
}

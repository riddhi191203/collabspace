"use client";
import { canProject } from "@collabspace/shared";
import { FolderOpen } from "lucide-react";
import { useWsQuery } from "@/lib/queries";
import type { FileMeta, ProjectDetail } from "@/lib/types";
import { FileList, UploadButton } from "../files";
import { Empty, ErrorState, Skeleton } from "../ui";

export function ProjectFiles({ project }: { project: ProjectDetail }) {
  const files = useWsQuery<FileMeta[]>(["files", project.id], `/projects/${project.id}/files`);
  const upload = canProject(project.role, "file:upload") && !project.archivedAt;
  if (files.isPending) return <Skeleton rows={4} />;
  if (files.error) return <ErrorState error={files.error} retry={() => void files.refetch()} />;
  return (
    <div className="max-w-3xl space-y-3 p-4 sm:p-6">
      {files.data.length ? (
        <>
          {upload && <UploadButton query={`projectId=${project.id}`} label="Add a file" />}
          <FileList files={files.data} canDelete={upload} />
        </>
      ) : (
        <Empty
          icon={<FolderOpen size={18} />}
          title="No project files yet"
          body="Keep briefs and reference material here. Files for one task stay on that task."
          action={upload && <UploadButton query={`projectId=${project.id}`} label="Add a file" />}
        />
      )}
    </div>
  );
}

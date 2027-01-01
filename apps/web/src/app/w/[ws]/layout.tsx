import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export default async function WorkspaceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ ws: string }>;
}) {
  return <Shell ws={(await params).ws}>{children}</Shell>;
}

"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ErrorState, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useMe } from "@/lib/queries";

/** Sends a signed-in person to their last workspace. */
export default function AppEntry() {
  const router = useRouter();
  const me = useMe();
  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace("/login");
    if (!me.data) return;
    const last = localStorage.getItem("lastWorkspace");
    const ws = me.data.workspaces.find((w) => w.id === last) ?? me.data.workspaces[0];
    router.replace(ws ? `/w/${ws.id}` : "/onboarding");
  }, [me.data, me.error, router]);
  return me.error && !(me.error instanceof ApiError) ? (
    <ErrorState error={me.error} retry={() => void me.refetch()} />
  ) : (
    <Skeleton rows={4} />
  );
}

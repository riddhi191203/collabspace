"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorText } from "@/lib/api";
import { shortDate } from "@/lib/format";
import { Button } from "./ui";

const LABEL: Record<string, string> = { github: "GitHub", google: "Google" };

export function ConnectedAccounts() {
  const client = useQueryClient();
  const identities = useQuery({
    queryKey: ["identities"],
    queryFn: () => api<{ provider: string; connectedAt: string }[]>("/auth/identities"),
  });
  if (!identities.data?.length) return null;
  return (
    <section>
      <h2 className="mb-1 font-semibold">Connected accounts</h2>
      {identities.data.map((i) => (
        <div key={i.provider} className="row border-b border-line py-1.5 text-[13px]">
          <span className="flex-1">
            {LABEL[i.provider] ?? i.provider}
            <span className="ml-2 text-xs text-muted">since {shortDate(i.connectedAt)}</span>
          </span>
          <Button
            variant="ghost"
            onClick={() =>
              void api(`/auth/identities/${i.provider}`, { method: "DELETE" })
                .then(() => {
                  toast.success(`${LABEL[i.provider] ?? i.provider} disconnected`);
                  return client.invalidateQueries({ queryKey: ["identities"] });
                })
                .catch((e) => toast.error(errorText(e)))
            }
          >
            Disconnect
          </Button>
        </div>
      ))}
      <p className="mt-1 text-xs text-muted">Signing in with it again reconnects it if the email still matches.</p>
    </section>
  );
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window;
const browserSubscription = async () =>
  (await navigator.serviceWorker.getRegistration("/sw.js"))?.pushManager.getSubscription() ?? null;

export function PushSettings() {
  const client = useQueryClient();
  const state = useQuery({
    queryKey: ["push"],
    queryFn: async () => {
      const server = await api<{ key: string | null; endpoints: string[] }>("/auth/push");
      const local = supported() ? await browserSubscription() : null;
      return { key: server.key, on: !!local && server.endpoints.includes(local.endpoint) };
    },
  });
  if (!state.data?.key) return null;
  const { key, on } = state.data;

  const toggle = async () => {
    if (on) {
      const local = await browserSubscription();
      if (!local) return;
      await api("/auth/push", { method: "DELETE", body: { endpoint: local.endpoint } });
      await local.unsubscribe();
    } else {
      if ((await Notification.requestPermission()) !== "granted")
        throw new Error("Your browser is blocking notifications for this site. Allow them in its site settings.");
      await navigator.serviceWorker.register("/sw.js");
      const { pushManager } = await navigator.serviceWorker.ready;
      const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const { endpoint, keys } = subscription.toJSON();
      await api("/auth/push", { method: "POST", body: { endpoint, keys } });
    }
  };

  return (
    <section>
      <h2 className="mb-1 font-semibold">Browser notifications</h2>
      <p className="mb-2 text-xs text-muted">
        {typeof window !== "undefined" && !supported()
          ? "This browser cannot receive push notifications."
          : "Get notified on this device, even with CollabSpace closed, until you sign out."}
      </p>
      <Button
        disabled={typeof window !== "undefined" && !supported()}
        onClick={() =>
          void toggle()
            .then(() => client.invalidateQueries({ queryKey: ["push"] }))
            .catch((e) => toast.error(errorText(e)))
        }
      >
        {on ? "Turn off on this device" : "Turn on for this device"}
      </Button>
    </section>
  );
}

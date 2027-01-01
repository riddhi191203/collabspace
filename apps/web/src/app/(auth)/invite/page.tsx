import { Suspense } from "react";
import { AcceptInvite } from "@/components/auth-forms";

export const metadata = { title: "Invitation" };
export default function Page() {
  return (
    <Suspense>
      <AcceptInvite />
    </Suspense>
  );
}

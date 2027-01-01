import { Suspense } from "react";
import { VerifyEmail } from "@/components/auth-forms";

export const metadata = { title: "Confirm email" };
export default function Page() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}

import { InviteLookupClient } from "../../invite/invite-lookup-client";

export function meta() { return [{ title: "Redeem Invitation | Ripple" }, { name: "robots", content: "noindex, nofollow" }]; }

export default function InviteLookupPage() {
  return <InviteLookupClient />;
}

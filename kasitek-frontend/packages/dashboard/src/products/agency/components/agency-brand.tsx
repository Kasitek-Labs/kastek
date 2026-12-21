import { AGENCY_NAME } from "../data/clients";

export function AgencyBrand() {
  return (
    <div className="lab-header-org">
      <img
        src="/vessel/svg/vessel-mark-on-light.svg"
        alt=""
        className="lab-brand-mark vessel-mark vessel-mark-light"
      />
      <img
        src="/vessel/svg/vessel-mark-on-dark.svg"
        alt=""
        className="lab-brand-mark vessel-mark vessel-mark-dark"
      />
      <span className="lab-header-org-name">{AGENCY_NAME}</span>
    </div>
  );
}

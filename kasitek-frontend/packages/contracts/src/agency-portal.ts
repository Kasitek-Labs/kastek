export interface PortalDesign {
  displayName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  supportEmail: string | null;
  emailSenderName: string | null;
  headline: string;
  welcomeMessage: string;
  coverImageUrl: string | null;
  layout: "split" | "centred";
  homeHeadline: string;
  homeMessage: string;
}

export interface PortalEditorState {
  draft: PortalDesign;
  published: PortalDesign | null;
  revision: number;
}

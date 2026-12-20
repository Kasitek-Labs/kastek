export type HelpProduct = 'nexus' | 'ripple' | 'vessel' | 'spectra' | 'platform';

export interface HelpProductMap {
  base: string;
  topics: Record<string, string>;
}

export const DOCS_ORIGIN: string;
export const HELP_MAP: Record<HelpProduct, HelpProductMap>;

export function helpTopicPath(product: HelpProduct | string, topic?: string): string;
export function docsHelpUrl(product: HelpProduct | string, topic?: string): string;
export function vesselClientHelpDestination(
  context: { branding?: { widgetConfig?: Record<string, unknown> | null } | null } | null | undefined,
  topic?: string,
): string;

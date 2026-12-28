import { useState, type ReactNode } from "react";
import { MemoryRouter, useInRouterContext } from "react-router-dom";
import {
  NEXUS_APPEARANCE_STORAGE_KEYS,
  NexusDesignFoundation,
  bootstrapNexusAppearance,
} from "../../src/app/session";

/**
 * Test-fixture wrapper over the production Nexus design foundation so browser
 * tests exercise real appearance persistence, legacy migration, portal scoping
 * and public-route isolation. Fixtures may seed the initial theme through the
 * optional `theme` prop.
 */
export function FixtureFoundation({
  theme,
  children,
}: {
  theme?: "light" | "dark";
  children: ReactNode;
}) {
  const inRouter = useInRouterContext();
  useState(() => {
    if (theme && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(NEXUS_APPEARANCE_STORAGE_KEYS.theme, theme);
      } catch {
        // Ignore unavailable storage.
      }
    }
    bootstrapNexusAppearance();
    return true;
  });

  const content = <NexusDesignFoundation>{children}</NexusDesignFoundation>;
  return inRouter ? (
    content
  ) : (
    <MemoryRouter initialEntries={["/console"]}>{content}</MemoryRouter>
  );
}

import type { NextConfig } from "next";

const legacyProductRedirects = [
  ["/products/growth", "/products/ripple"],
  ["/products/agents", "/products/nexus"],
  ["/products/agencies", "/products/vessel"],
  ["/products/agency", "/products/vessel"],
].map(([source, destination]) => ({
  source,
  destination,
  permanent: true,
}));

const nextConfig: NextConfig = {
  async redirects() {
    return [
      ...legacyProductRedirects,
      ...["/playground", "/demo", "/pricing"].map((source) => ({
        source,
        destination: "/#products",
        permanent: false,
      })),
    ];
  },
};

export default nextConfig;

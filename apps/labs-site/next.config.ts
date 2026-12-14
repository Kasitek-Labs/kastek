import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return ["/playground", "/demo", "/pricing"].map((source) => ({
      source,
      destination: "/#products",
      permanent: false,
    }));
  },
};

export default nextConfig;

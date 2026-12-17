/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // « Projets » est devenu « Workspaces » : les anciens liens restent valables
  async redirects() {
    return [{ source: "/projects", destination: "/workspaces", permanent: false }];
  },
};
export default nextConfig;

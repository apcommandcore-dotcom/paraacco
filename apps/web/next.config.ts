import type { NextConfig } from "next";

// 2026-12-08(CODE_TASK_web-slim-round2_20261208.md B3、D1):只剩轉址的路由資料夾刪掉,改在這裡轉址,
// 舊書籤不會 404。/inbox?tab=vendors 先比對(有 query 條件的規則要放前面)。
// /reconciliation 仍有實際功能(對帳明細勾稽),沒刪、不轉址。
const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/inbox",
        has: [{ type: "query", key: "tab", value: "vendors" }],
        destination: "/admin/pending-vendors",
        permanent: false,
      },
      { source: "/inbox", destination: "/documents", permanent: false },
      { source: "/dashboard", destination: "/documents", permanent: false },
      { source: "/purchases", destination: "/documents", permanent: false },
      { source: "/assets", destination: "/documents", permanent: false },
      { source: "/warranty", destination: "/documents", permanent: false },
    ];
  },
};

export default nextConfig;

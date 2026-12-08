"use client";

// 待建檔供應商(2026-12-08,CODE_TASK_web-slim-round2_20261208.md B2)—— 原本在處理中心 /inbox?tab=vendors,
// 處理中心併入總覽後搬到管理後台,放在「供應商與分類」旁邊;元件本體 components/pending-vendors.tsx 不變。
// 舊網址 /inbox?tab=vendors 由 next.config.ts 的 redirects 轉到這裡。
import { AppShell } from "@/components/app-shell";
import { AdminNav } from "@/components/admin-nav";
import { PendingVendors } from "@/components/pending-vendors";

export default function AdminPendingVendorsPage() {
  return (
    <AppShell>
      <h1 className="mb-4 text-xl font-semibold tracking-wide">管理 — 待建檔供應商</h1>
      <AdminNav />
      <PendingVendors />
    </AppShell>
  );
}

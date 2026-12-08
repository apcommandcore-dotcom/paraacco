"use client";

// 收件匣(規格 3.5.1)—— 原本是「拖放上傳 + 處理佇列」,2026-09-18 改成純處理監控頁:
// 手動上傳欄位已經拿掉,文件進件改成每天 22:00 自動掃描 Bookkeeper_Scanner 資料夾(見
// apps/api/src/routes/batch-import.ts、Claude Code Remote 排程),這裡只保留佇列狀態顯示。
// 8 步驟進度視覺化進度條(2026-09-17,依 paraacco.dc.html 設計稿的 8 格填色邏輯實作:
// n < currentStage 的格子填色,失敗時最後一格改紅色,不是原本純文字 stageKey(status) 的
// 簡化版——純文字版本在供應商名稱較長時會把整列撐到換行、Pipeline 欄位溢出桌面版表格。
// 2026-12-08(CODE_TASK_overview-months-inbox-slim_20261208.md):拿掉「處理佇列」分頁與表格(連同 8 格進度條),
// 只留統計格 + 待建檔供應商區塊;統計格新增 NO FIELDS(跑完但沒抓到供應商與金額,點了到 /documents?missing=fields)。
// ?tab=vendors 舊連結落在同一畫面。5 秒輪詢維持。

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { useScope } from "@/components/scope-context";
import { Button } from "@/components/ui/button";
import { PendingVendors } from "@/components/pending-vendors";
import { apiFetch, type DocumentRow } from "@/lib/api";
import { isMissingFields } from "@/lib/doc-filters";

export default function InboxPage() {
  return (
    <Suspense fallback={null}>
      <InboxRoot />
    </Suspense>
  );
}

function InboxRoot() {
  const { scope } = useScope();
  const [documents, setDocuments] = useState<DocumentRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // 收件匣清單依側邊欄範圍切換器篩選(2026-09-07 補完設計落差任務書任務 2)。
  const loadDocuments = useCallback(async () => {
    try {
      const path = scope ? `/api/documents?ownership=${scope}` : "/api/documents";
      const data = await apiFetch<{ documents: DocumentRow[] }>(path);
      setDocuments(data.documents);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [scope]);

  useEffect(() => {
    loadDocuments();
    // 簡化版輪詢(不是 websocket/SSE)——收件匣頁面停留時每 5 秒重抓一次,足夠看到 pipeline
    // 進度變化,之後如果覆核量大再考慮換成即時推送。
    const timer = setInterval(loadDocuments, 5000);
    return () => clearInterval(timer);
  }, [loadDocuments]);

  // 處理中心頂部統計磚(2026-09-18,對齊 design「paraacco copy-對齊後台copy.dc.html」
  // 處理中心畫面的 IN QUEUE/PROCESSING/FAILED/TODAY 四格)—— 純前端從已經抓回來的
  // documents 陣列算,沒有另外呼叫聚合端點,量體大了再考慮換後端算。
  const stats = useMemo(() => {
    const docs = documents ?? [];
    const today = new Date().toDateString();
    const inQueue = docs.filter((d) => d.status === "queued").length;
    const processing = docs.filter((d) =>
      ["validating", "ocr", "extract", "classifying", "matching", "vendor_check", "retry"].includes(d.status),
    ).length;
    const failed = docs.filter((d) => d.status === "failed").length;
    const archivedToday = docs.filter((d) => d.status === "archived" && new Date(d.createdAt).toDateString() === today).length;
    // NO FIELDS:判斷式見 lib/doc-filters.ts isMissingFields(總覽 ?missing=fields 用同一個)。
    // 總覽列表不列物件附件(purchaseRelation = supporting),這裡也排除,兩邊筆數一致。
    const noFields = docs.filter((d) => d.purchaseRelation !== "supporting" && isMissingFields(d)).length;
    return { inQueue, processing, failed, noFields, archivedToday };
  }, [documents]);

  return (
    <AppShell>
      <div className="mb-6 flex items-baseline justify-between">
        <h1 className="text-xl font-semibold tracking-wide">處理中心</h1>
        <Button variant="ghost" size="sm" onClick={loadDocuments}>
          <RefreshCw size={14} className="mr-2" />
          重新整理
        </Button>
      </div>

      {loadError && (
        <div className="mb-4 flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle size={14} />
          讀取文件列表失敗:{loadError}
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="排隊中" en="IN QUEUE" value={stats.inQueue} />
        <StatTile label="OCR／擷取中" en="PROCESSING" value={stats.processing} />
        <StatTile label="失敗與等待重試" en="FAILED" value={stats.failed} tone="destructive" />
        <StatTile
          label="跑完但沒抓到欄位"
          en="NO FIELDS"
          value={stats.noFields}
          tone="destructive"
          href={stats.noFields > 0 ? "/documents?missing=fields" : undefined}
        />
        <StatTile label="今日已歸檔" en="TODAY" value={stats.archivedToday} tone="success" />
      </div>

      {/* 小標題由 PendingVendors 自己的 CardTitle「待建檔供應商(n 個統編)」提供,不再重複加 h2。 */}
      <PendingVendors />
    </AppShell>
  );
}

function StatTile({
  label,
  en,
  value,
  tone,
  href,
}: {
  label: string;
  en: string;
  value: number;
  tone?: "destructive" | "success";
  href?: string;
}) {
  const body = (
    <>
      <div className="font-mono text-[10px] tracking-[0.12em] text-foreground-3">{en}</div>
      <div
        className={`mt-1 text-2xl font-bold ${
          tone === "destructive" && value > 0 ? "text-destructive" : tone === "success" ? "text-ok" : "text-foreground"
        }`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-xs text-foreground-2">{label}</div>
    </>
  );
  if (href) {
    return (
      <Link href={href} className="block border border-line bg-surface px-4 py-3 no-underline hover:border-border">
        {body}
      </Link>
    );
  }
  return <div className="border border-line bg-surface px-4 py-3">{body}</div>;
}

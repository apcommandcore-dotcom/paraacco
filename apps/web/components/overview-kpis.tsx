"use client";

// 總覽頂部 KPI(2026-09-26,Theo:「總覽和清單功能重複,保留總覽就好」)—— 原本 /dashboard
// 的 KPI 卡片 + 多個 widget,跟 /documents 清單內容重疊。合併後「總覽」= 這一排精簡 KPI +
// 下方文件清單(documents/page.tsx),/dashboard 改成轉址到 /documents。
// 本月金額依「發票/帳單日期」(invoiceDate,沒有才用 docDate)算,不是匯入日期。
// 2026-12-04:拿掉「即將到期/逾期」KPI 卡與它專用的 /api/warranty 抓取(只算保固;Theo 不需要提醒)。
// 2026-12-08(CODE_TASK_web-slim-round2_20261208.md B):處理中心併入總覽——加「未處理完」(排隊+OCR/擷取中合一格)、
// 「跑完但沒抓到欄位」(→ /documents?missing=fields,判斷式見 lib/doc-filters.ts);停留時每 15 秒重抓。

import { useEffect, useState } from "react";
import Link from "next/link";
import { useScope } from "@/components/scope-context";
import { apiFetch, type DocumentRow } from "@/lib/api";
import { isMissingFields } from "@/lib/doc-filters";
import { formatCents } from "@/lib/format";

function thisMonthPrefix(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function OverviewKpis() {
  const { scope } = useScope();
  const [docs, setDocs] = useState<DocumentRow[] | null>(null);

  useEffect(() => {
    const q = scope ? `?ownership=${scope}` : "";
    let cancelled = false;
    setDocs(null);
    const load = () =>
      apiFetch<{ documents: DocumentRow[] }>(`/api/documents${q}`)
        .then((d) => !cancelled && setDocs(d.documents))
        .catch(() => !cancelled && setDocs((prev) => prev ?? []));
    load();
    // 原處理中心是 5 秒輪詢;總覽同時還有下方清單,改 15 秒,夠看 pipeline 進度又不會一直打整包 /api/documents。
    const timer = setInterval(load, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [scope]);

  const month = thisMonthPrefix();
  const pending = docs?.filter((d) => d.status === "review").length;
  const failed = docs?.filter((d) => d.status === "failed").length;
  const queued = docs?.filter((d) => d.status === "queued").length;
  const processing = docs?.filter((d) =>
    ["validating", "ocr", "extract", "classifying", "matching", "vendor_check", "retry"].includes(d.status),
  ).length;
  const unfinished = queued != null && processing != null ? queued + processing : undefined;
  const noFields = docs?.filter((d) => d.purchaseRelation !== "supporting" && isMissingFields(d)).length;
  const monthCents = docs
    ?.filter((d) => (d.invoiceDate ?? d.docDate ?? "").startsWith(month) && d.amountCents != null && d.status !== "dup")
    .reduce((s, d) => s + (d.amountCents ?? 0), 0);

  const items: { label: string; value: string | undefined; hint: string; href: string; alert?: boolean }[] = [
    { label: "待覆核", value: pending?.toString(), hint: "份,點擊前往覆核", href: "/review", alert: !!pending },
    {
      label: "未處理完",
      value: unfinished?.toString(),
      hint: queued != null ? `排隊 ${queued}／處理中 ${processing}` : "排隊／處理中",
      href: "/documents?status=queued",
    },
    { label: "處理失敗", value: failed?.toString(), hint: "份", href: "/documents?status=failed", alert: !!failed },
    { label: "跑完但沒抓到欄位", value: noFields?.toString(), hint: "份,供應商與金額都空", href: "/documents?missing=fields", alert: !!noFields },
    {
      label: `本月單據金額(${Number(month.slice(5))} 月)`,
      value: monthCents != null ? formatCents(monthCents, { round: true }) : undefined,
      hint: "依發票/帳單日期,點擊看月報表",
      href: `/reports?month=${month}`,
    },
  ];

  return (
    <div className="mb-5 grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
      {items.map((it) => (
        <Link key={it.label} href={it.href} className="border border-line bg-surface px-4 py-3 no-underline hover:border-border">
          <div className="text-xs text-foreground-3">{it.label}</div>
          <div className={`mt-1 font-mono text-xl font-bold ${it.alert ? "text-destructive" : "text-foreground"}`}>{it.value ?? "…"}</div>
          <div className="text-[11px] text-foreground-3">{it.hint}</div>
        </Link>
      ))}
    </div>
  );
}

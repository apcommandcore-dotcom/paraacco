"use client";

// 2026-09-26:總覽與清單合併——這一頁就是「總覽」(頂部 OverviewKpis + 文件列表),/dashboard
// 轉址到這裡。列表日期欄改成「發票/帳單日期」,匯入(建立)時間只在詳情裡顯示;詳情 Drawer
// 直接內嵌 PDF(優先裁切轉正後的顯示檔),並可開新視窗看原始掃描檔。
//
// 清單頁 = 文件列表 + 詳情 Drawer(規格 3.2、3.3)。2026-09-18 拿掉依購買案/依資產兩個
// 分頁——Theo 明確要求「不需要留購買案和資產等標籤,直接刪掉」,清單只剩單一份文件列表,
// 不再分三種 view。PurchasesView/AssetsView 兩個元件本體先保留在檔案裡不刪(還有其他地方
// 可能之後要用同一套邏輯),只是 DocumentsRoot 不再 render 它們、也拿掉切換用的分段按鈕。
// 舊的 /purchases、/assets 兩個 redirect 路由(見各自 page.tsx)因此會落到單純的文件列表,
// 不是專屬畫面,先不特別處理——如果之後要澈底清掉再一併調整那兩個 redirect。
// 2026-12-08(CODE_TASK_overview-months-inbox-slim_20261208.md):列表區先顯示月份卡片(依 invoiceDate ?? docDate
// 的 YYYY-MM,無日期另一張卡),點卡片進 ?month=YYYY-MM(或 none)才列那個月的單據;搜尋框有字時改顯示跨月份平面結果;
// ?missing=fields(處理中心 NO FIELDS)跳過月份卡片,只列跑完但沒抓到供應商與金額的單據。狀態篩選改存在網址 ?status=。
// 2026-12-08(CODE_TASK_web-slim-round2_20261208.md C、D):詳情 Drawer 拿掉「確認無誤」「退回待覆核」,待覆核文件改成
// 「前往覆核」連到 /review?doc=<id>(覆核只留工作台一個入口);刪掉沒被 render 的 PurchasesView、AssetsView 與只供它們用的程式。

import { Fragment, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Pencil, Search, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { VendorName } from "@/components/vendor-name";
import { ObjectPanel } from "@/components/object-panel";
import { ExpandAllToggle, ExpandButton, useExpandState } from "@/components/expand-state";
import { ItemSubRows, useObjectItems } from "@/components/object-items";
import { IncludeRecurringToggle, useIncludeRecurring } from "@/components/include-recurring-toggle";
import { OverviewKpis } from "@/components/overview-kpis";
import { useScope } from "@/components/scope-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Drawer } from "@/components/ui/drawer";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  API_BASE,
  apiFetch,
  documentOwnershipLabel,
  DOC_STATUS_LABELS,
  INSTALLMENT_STATE_LABELS,
  OWNERSHIP_LABELS,
  STAGE_LABELS,
  type DocumentRow,
  type ExtractedField,
  type DocumentFile,
  type PurchaseRow,
  type OwnershipScope,
  type ProcessingJob,
  type ActivityLogEntry,
  type InstallmentPlanRow,
} from "@/lib/api";
import { NasLocation } from "@/components/nas-location";
import { fieldLabel, formatCents } from "@/lib/format";
import { FieldValue } from "@/components/field-value";
import { isMissingFields } from "@/lib/doc-filters";

function statusVariant(status: string): "default" | "warning" | "destructive" | "success" | "outline" {
  if (status === "failed" || status === "rejected" || status === "scrap") return "destructive";
  if (status === "review" || status === "retry" || status === "moving" || status === "pending") return "warning";
  if (status === "archived" || status === "approved" || status === "active") return "success";
  return "outline";
}

// 信心分數分級(規格 2.9):≥90 綠、60–89 黃、<60 紅。「進階／稽核」區的 OCR 信心分數/處理
// 歷程共用這組配色,跟畫面上其他信心分數顯示(例如待覆核工作台)保持一致。
function confidenceVariant(conf: number | null): "success" | "warning" | "destructive" | "outline" {
  if (conf == null) return "outline";
  if (conf >= 90) return "success";
  if (conf >= 60) return "warning";
  return "destructive";
}

function jobStatusVariant(status: string): "default" | "warning" | "destructive" | "success" | "outline" {
  if (status === "failed") return "destructive";
  if (status === "retry" || status === "running" || status === "waiting_review") return "warning";
  if (status === "completed") return "success";
  return "outline";
}

function DocumentsRoot() {
  const searchParams = useSearchParams();
  // 2026-09-29:?view=purchase&id=PUR-… 開物件詳情(物件 = 一筆消費,CODE_TASK_purchase-object-merge-docs_20260929_V1.01.md
  // 2.2)。2026-09-18 已拿掉購買案分頁,這裡不加回分頁,只在總覽上開物件 Drawer(月報表、覆核頁、依標題瀏覽、保固頁都連到這裡)。
  const objectId = searchParams.get("view") === "purchase" ? searchParams.get("id") : null;
  const selectedId = objectId ? null : searchParams.get("id");

  return (
    <AppShell>
      <div className="mb-4 flex items-baseline gap-2.5">
        <h1 className="m-0 text-[23px] font-extrabold tracking-tight">總覽</h1>
        <span className="font-mono text-[10px] tracking-[0.16em] text-foreground-3">OVERVIEW</span>
      </div>
      <OverviewKpis />
      <DocumentsView selectedId={selectedId} initialQuery={searchParams.get("q") ?? ""} />
      <ObjectDrawer purchaseId={objectId} />
    </AppShell>
  );
}

function ObjectDrawer({ purchaseId }: { purchaseId: string | null }) {
  const router = useRouter();
  const [purchase, setPurchase] = useState<PurchaseRow | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    setPurchase(null);
    if (!purchaseId) return;
    apiFetch<{ purchase: PurchaseRow }>(`/api/purchases/${purchaseId}`)
      .then((d) => setPurchase(d.purchase))
      .catch(() => setPurchase(null));
  }, [purchaseId, reloadKey]);
  return (
    <Drawer open={!!purchaseId} onClose={() => router.push("/documents")} title={purchaseId ? `物件 ${purchaseId}` : ""}>
      {purchaseId && (
        <div className="space-y-3 text-sm">
          {purchase && (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-semibold">{purchase.summary}</span>
              <span className="text-foreground-2">{purchase.vendorNameRaw}</span>
              <span className="font-mono">
                {formatCents(purchase.amountCents, { currency: purchase.currency })}
              </span>
              <span className="font-mono text-xs text-foreground-3">{purchase.purchaseDate}</span>
              <span className="text-xs text-foreground-3">{OWNERSHIP_LABELS[purchase.ownership as OwnershipScope] ?? purchase.ownership}</span>
            </div>
          )}
          <ObjectPanel purchaseId={purchaseId} onChanged={() => setReloadKey((k) => k + 1)} />
        </div>
      )}
    </Drawer>
  );
}

// --- 依文件 ---

interface LinkRow {
  relationKind: string;
  linkedBy: string;
  confidenceScore: number | null;
}

// purchaseLinks/assetLinks 現在 join 進對應項目的品名/金額/狀態(2026-09-19,「彈性標籤
// 項目」拆項功能——關聯項目原本只顯示內部 ID,現在補上摘要跟金額才看得出這是什麼)。
// leftJoin 理論上可能沒對到(項目被刪除的極端情況),summary/name 用 null 保底。
interface DocumentDetail {
  document: DocumentRow;
  fields: ExtractedField[];
  files: DocumentFile[];
  localRoot?: string;
  purchaseLinks: (LinkRow & {
    purchaseId: string;
    summary: string | null;
    amountCents: number | null;
    currency: string | null;
    status: string | null;
  })[];
  assetLinks: (LinkRow & {
    assetId: string;
    name: string | null;
    amountCents: number | null;
    currency: string | null;
    status: string | null;
  })[];
  processingJobs: ProcessingJob[];
}

// 自訂新增項目表單初始值(2026-09-19)—— 品名/金額必填,其他欄位開表單時會用來源文件的
// ownership/供應商/發票日期預填(使用者可改),不是憑空要求重新輸入一次已經 OCR 過的資訊。
const EMPTY_ITEM_FORM = {
  summary: "",
  amount: "",
  purchaseDate: "",
  ownership: "corp" as OwnershipScope,
  vendorNameRaw: "",
  tags: "",
};

// 2026-12-08:月份歸屬 = 排序用的同一個日期(invoiceDate ?? docDate)取 YYYY-MM;都沒有 = "none"。
function docMonth(doc: DocumentRow): string {
  const d = doc.invoiceDate ?? doc.docDate;
  return d && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : "none";
}

function monthLabel(key: string): string {
  if (key === "none") return "無日期";
  return `${key.slice(0, 4)} 年 ${Number(key.slice(5, 7))} 月`;
}

type MonthSummary = { key: string; count: number; cents: number; noAmount: number; foreign: number; review: number };

function summarizeMonths(docs: DocumentRow[]): MonthSummary[] {
  const map = new Map<string, MonthSummary>();
  for (const d of docs) {
    const key = docMonth(d);
    const m = map.get(key) ?? { key, count: 0, cents: 0, noAmount: 0, foreign: 0, review: 0 };
    m.count += 1;
    if (d.amountCents == null) m.noAmount += 1;
    else if (d.currency && d.currency !== "TWD") m.foreign += 1;
    else m.cents += d.amountCents;
    if (d.status === "review") m.review += 1;
    map.set(key, m);
  }
  return [...map.values()].sort((a, b) => {
    if (a.key === "none") return 1;
    if (b.key === "none") return -1;
    return b.key.localeCompare(a.key);
  });
}

function MonthCards({ months, onOpen }: { months: MonthSummary[]; onOpen: (key: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {months.map((m) => (
        <button
          key={m.key}
          type="button"
          onClick={() => onOpen(m.key)}
          className="border border-line bg-surface px-4 py-3 text-left hover:border-border"
        >
          <div className="text-xs text-foreground-3">{monthLabel(m.key)}</div>
          <div className="mt-1 font-mono text-xl font-bold text-foreground">{formatCents(m.cents, { round: true })}</div>
          <div className="mt-0.5 text-[11px] text-foreground-3">
            {m.count} 張
            {m.noAmount > 0 && ` · ${m.noAmount} 張無金額`}
            {m.foreign > 0 && ` · ${m.foreign} 張外幣未計`}
          </div>
          {m.review > 0 && <div className="mt-1 text-[11px] font-semibold text-warning">待覆核 {m.review} 張</div>}
        </button>
      ))}
    </div>
  );
}

function DocumentsView({
  selectedId,
  initialQuery,
}: {
  selectedId: string | null;
  initialQuery: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { scope } = useScope();
  const [documents, setDocuments] = useState<DocumentRow[] | null>(null);
  const [includeRecurring, setIncludeRecurring] = useIncludeRecurring("overview");
  const expand = useExpandState("overview");
  // 2026-12-08:狀態篩選、月份、missing 都放網址,月份切換用 router.push(瀏覽器上一頁可回月份卡片)。
  const statusFilter = searchParams.get("status") ?? "";
  const monthParam = searchParams.get("month");
  const missingFields = searchParams.get("missing") === "fields";
  const urlWith = useCallback(
    (patch: Record<string, string | null>) => {
      const p = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v == null || v === "") p.delete(k);
        else p.set(k, v);
      }
      const qs = p.toString();
      return qs ? `/documents?${qs}` : "/documents";
    },
    [searchParams],
  );
  const setStatusFilter = (v: string) => router.replace(urlWith({ status: v, view: null, id: null }));
  const [query, setQuery] = useState(initialQuery);
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 「進階／稽核」收合區(2026-09-16,v8 設計稿分層對齊)—— 預設收起,只顯示結論;稽核日誌
  // 是額外一次 API 呼叫,故意等使用者真的展開才抓,不是每次開文件就打。
  const [auditOpen, setAuditOpen] = useState(false);
  const [activity, setActivity] = useState<ActivityLogEntry[] | null>(null);
  // 自訂新增項目(2026-09-19)—— 一張發票可能買了好幾樣不同的東西(例如同時買 Switch 主機、
  // 健身環套組、遊戲片),需要能把同一份來源文件拆成好幾筆獨立的「項目」,各自有自己的品名/
  // 金額/標籤,但全部連回同一份文件——後端 POST /api/purchases 的 linkDocumentId 早在
  // 2026-09-16「彈性標籤項目」模型定案時就支援這個用法(document_purchase_links 本來就是
  // 多對多),這裡補的是這個 Drawer 裡的新增項目表單,不是新的後端能力。
  const [showItemForm, setShowItemForm] = useState(false);
  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM);
  const [submittingItem, setSubmittingItem] = useState(false);

  // 文件顯示名稱行內編輯(2026-09-18)—— 清單拿掉購買案/資產分頁後,「文件」欄改成可編輯
  // 的顯示名稱,不是唯讀 DOC ID。OCR 現在會在該欄還是 null 時用品名(itemName)填入預設值
  // (見 lib/api.ts 型別註解、CODE_TASK_document-fields-additions_20260918.md),但舊文件
  // 或 OCR 也沒擷取到品名時仍可能是 null,空值時 fallback 顯示供應商名稱或 DOC ID。
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingName, setSavingName] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);

  function startEditName(doc: DocumentRow, e: React.MouseEvent) {
    e.stopPropagation();
    setEditingId(doc.id);
    setEditValue(doc.displayName ?? doc.vendorNameRaw ?? "");
  }

  async function saveEditName(id: string, e?: React.MouseEvent | React.KeyboardEvent) {
    e?.stopPropagation();
    setSavingName(true);
    try {
      const result = await apiFetch<{ ok: true; displayName: string | null }>(`/api/documents/${id}/display-name`, {
        method: "POST",
        body: JSON.stringify({ displayName: editValue }),
      });
      setDocuments((prev) => prev?.map((d) => (d.id === id ? { ...d, displayName: result.displayName } : d)) ?? null);
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingName(false);
    }
  }

  function cancelEditName(e?: React.MouseEvent) {
    e?.stopPropagation();
    setEditingId(null);
  }

  // 依側邊欄範圍切換器篩選(2026-09-07 補完設計落差任務書任務 2)。
  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (scope) params.set("ownership", scope);
      const qs = params.toString();
      const data = await apiFetch<{ documents: DocumentRow[] }>(qs ? `/api/documents?${qs}` : "/api/documents");
      setDocuments(data.documents);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [statusFilter, scope]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const loadDetail = useCallback((id: string) => {
    apiFetch<DocumentDetail>(`/api/documents/${id}`)
      .then(setDetail)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setAuditOpen(false);
    setActivity(null);
    setShowItemForm(false);
    setItemForm(EMPTY_ITEM_FORM);
    loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // 2026-09-29(CODE_TASK_purchase-object-merge-docs_20260929_V1.01.md):「新增項目」改成在物件裡新增品項——
  // 物件 = 一筆消費,一份文件只屬於一個物件;這份文件還沒有物件時先建物件(發票明細自動變品項),再加這個品項。
  // 原本「同一份文件拆成好幾筆獨立採購案、各自貼標籤」的做法停用(品項目前沒有標籤)。
  async function addItem() {
    if (!detail || !itemForm.summary.trim() || !itemForm.amount) return;
    setSubmittingItem(true);
    setError(null);
    try {
      let purchaseId = detail.purchaseLinks.find((l) => l.relationKind !== "duplicate_evidence")?.purchaseId;
      if (!purchaseId) {
        const created = await apiFetch<{ purchaseId: string }>("/api/purchases/merge", {
          method: "POST",
          body: JSON.stringify({ documentIds: [detail.document.id] }),
        });
        purchaseId = created.purchaseId;
      }
      await apiFetch(`/api/purchases/${purchaseId}/items`, {
        method: "POST",
        body: JSON.stringify({
          name: itemForm.summary.trim(),
          amountCents: Math.round(Number(itemForm.amount) * 100),
          ownership: itemForm.ownership === detail.document.ownership ? null : itemForm.ownership,
        }),
      });
      setItemForm(EMPTY_ITEM_FORM);
      setShowItemForm(false);
      loadDetail(detail.document.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingItem(false);
    }
  }

  useEffect(() => {
    if (!auditOpen || !selectedId || activity !== null) return;
    apiFetch<{ activity: ActivityLogEntry[] }>(`/api/activity?entityType=document&entityId=${selectedId}`)
      .then((data) => setActivity(data.activity))
      .catch(() => setActivity([]));
  }, [auditOpen, selectedId, activity]);

  // 預設排序依發票日期(2026-09-18,Theo 要求)—— Code 已在
  // CODE_TASK_document-fields-additions_20260918.md 補上專屬的 invoiceDate 欄位(單純是
  // 單據開立日,不像 docDate 會被「繳費期限優先」規則影響),這裡改成優先用 invoiceDate,
  // 只有舊文件或這次 OCR 沒擷取到 invoiceDate 時才 fallback 用 docDate 近似。兩者都沒有的
  // 文件排到最後面,不是排在最前面(避免空值文件洗版到清單頂端)。
  // 2026-09-29:定期繳費帳單預設不列(「包含定期繳費」切換,見 components/include-recurring-toggle.tsx)。
  const hiddenRecurring = includeRecurring ? 0 : (documents ?? []).filter((d) => d.recurringSeriesId).length;
  const objectItems = useObjectItems((documents ?? []).map((d) => (d.purchaseRelation === "primary" ? d.purchaseId : null)));
  // 2026-09-29:物件的附件(出貨單/收據…)收在主文件底下,不自成一列(主文件列顯示附件數、可展開品項)。
  const attachmentCount = new Map<string, number>();
  for (const d of documents ?? []) if (d.purchaseRelation === "supporting" && d.purchaseId) attachmentCount.set(d.purchaseId, (attachmentCount.get(d.purchaseId) ?? 0) + 1);
  // 2026-12-08:base = 目前篩選(狀態、包含定期繳費、missing)下的全部主文件;月份卡片從 base 算,張數加總 = base 筆數。
  const base = (documents ?? [])
    .filter((doc) => doc.purchaseRelation !== "supporting")
    // missing=fields 時不套「包含定期繳費」,筆數要跟處理中心 NO FIELDS 一致。
    .filter((doc) => missingFields || includeRecurring || !doc.recurringSeriesId)
    .filter((doc) => !missingFields || isMissingFields(doc));
  const months = summarizeMonths(base);
  const searching = !!query.trim();
  // 顯示模式:搜尋或 missing=fields → 跨月份平面表格;有 month → 該月表格;否則月份卡片。
  const mode: "cards" | "month" | "flat" = searching || missingFields ? "flat" : monthParam ? "month" : "cards";
  const datedMonths = months.filter((m) => m.key !== "none").map((m) => m.key); // 新到舊
  const monthIdx = monthParam ? datedMonths.indexOf(monthParam) : -1;
  const olderMonth = monthIdx >= 0 && monthIdx < datedMonths.length - 1 ? datedMonths[monthIdx + 1] : null;
  const newerMonth = monthIdx > 0 ? datedMonths[monthIdx - 1] : null;
  const goMonth = (key: string | null) => router.push(urlWith({ month: key, view: null, id: null }));
  const filtered = base
    .filter((doc) => mode !== "month" || docMonth(doc) === monthParam)
    .filter((doc) => {
      if (!query.trim()) return true;
      const q = query.trim().toLowerCase();
      return (
        doc.id.toLowerCase().includes(q) ||
        (doc.vendorNameRaw ?? "").toLowerCase().includes(q) ||
        (doc.vendorName ?? "").toLowerCase().includes(q) ||
        (doc.invoiceNo ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const aDate = a.invoiceDate ?? a.docDate;
      const bDate = b.invoiceDate ?? b.docDate;
      if (!aDate && !bDate) return 0;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return bDate.localeCompare(aDate);
    });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜尋文件編號 / 供應商 / 發票號碼" className="pl-8" />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 border border-input bg-background px-3 text-sm"
        >
          <option value="">全部狀態</option>
          {Object.entries(DOC_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <IncludeRecurringToggle value={includeRecurring} onChange={setIncludeRecurring} hiddenCount={hiddenRecurring} />
        {mode !== "cards" && <ExpandAllToggle value={expand.allExpanded} onChange={expand.setAllExpanded} />}
      </div>

      {error && <div className="mb-4 border border-destructive-line bg-destructive-bg p-3 text-sm text-destructive">{error}</div>}

      {missingFields && (
        <div className="mb-3 flex flex-wrap items-baseline gap-3 text-sm">
          <span className="font-semibold">跑完但沒抓到欄位:{base.length} 份</span>
          <Link href={urlWith({ missing: null, view: null, id: null })} className="text-xs text-foreground-2 hover:underline">
            清除篩選
          </Link>
        </div>
      )}

      {mode === "month" && monthParam && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => goMonth(null)} className="text-xs text-foreground-2 hover:text-foreground hover:underline">
            ← 全部月份
          </button>
          <h2 className="m-0 text-base font-semibold">{monthLabel(monthParam)}</h2>
          {monthParam !== "none" && (
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="sm" disabled={!olderMonth} onClick={() => olderMonth && goMonth(olderMonth)}>
                ‹ 上一個月
              </Button>
              <Button variant="ghost" size="sm" disabled={!newerMonth} onClick={() => newerMonth && goMonth(newerMonth)}>
                下一個月 ›
              </Button>
            </div>
          )}
        </div>
      )}

      {mode === "cards" && (
        <>
          {documents === null && <div className="p-4 text-sm text-muted-foreground">載入中…</div>}
          {documents !== null && months.length === 0 && <div className="p-4 text-sm text-muted-foreground">沒有符合的文件。</div>}
          {months.length > 0 && <MonthCards months={months} onOpen={(key) => goMonth(key)} />}
        </>
      )}

      {mode !== "cards" && (
      <Card>
        <CardContent className="p-0">
          {documents === null && <div className="p-4 text-sm text-muted-foreground">載入中…</div>}
          {documents !== null && filtered.length === 0 && <div className="p-4 text-sm text-muted-foreground">沒有符合的文件。</div>}
          {filtered.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>發票/帳單日期</TableHead>
                  <TableHead>文件</TableHead>
                  <TableHead>供應商</TableHead>
                  <TableHead>發票號碼</TableHead>
                  <TableHead>金額</TableHead>
                  <TableHead>歸屬</TableHead>
                  <TableHead>狀態</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((doc) => {
                  const objItems = doc.purchaseId ? (objectItems.get(doc.purchaseId) ?? []) : [];
                  const open = !!doc.purchaseId && expand.isExpanded(doc.purchaseId);
                  return (
                  <Fragment key={doc.id}>
                  <TableRow className="cursor-pointer" onClick={() => router.push(urlWith({ view: "document", id: doc.id }))}>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      <span className="mr-1 inline-block align-middle">
                        <ExpandButton expanded={open} onClick={() => doc.purchaseId && expand.toggle(doc.purchaseId)} count={objItems.length} />
                      </span>
                      {doc.invoiceDate ?? doc.docDate ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="max-w-[240px]">
                      {editingId === doc.id ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            ref={editInputRef}
                            autoFocus
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveEditName(doc.id);
                              if (e.key === "Escape") cancelEditName();
                            }}
                            className="h-7 w-full border border-primary bg-background px-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={(e) => saveEditName(doc.id, e)}
                            disabled={savingName}
                            className="flex-none text-ok hover:opacity-70"
                            aria-label="儲存"
                          >
                            <Check size={13} />
                          </button>
                          <button type="button" onClick={cancelEditName} className="flex-none text-muted-foreground hover:opacity-70" aria-label="取消">
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <div className="group flex items-center gap-1.5">
                          <span className="truncate text-foreground">{doc.displayName ?? doc.vendorNameRaw ?? doc.id}</span>
                          <button
                            type="button"
                            onClick={(e) => startEditName(doc, e)}
                            className="flex-none text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground"
                            aria-label="編輯名稱"
                          >
                            <Pencil size={11} />
                          </button>
                        </div>
                      )}
                      <div className="font-mono text-[10px] text-muted-foreground">
                        {doc.id}
                        {doc.purchaseId && (
                          <span className="ml-1.5 text-foreground-3">
                            · 物件 {doc.purchaseId}
                            {attachmentCount.get(doc.purchaseId) ? ` · 附件 ${attachmentCount.get(doc.purchaseId)}` : ""}
                            {objItems.length ? ` · 品項 ${objItems.length}` : ""}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate"><VendorName doc={doc} /></TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">{doc.invoiceNo ?? "—"}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatCents(doc.amountCents, { currency: doc.currency })}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{documentOwnershipLabel(doc)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant={statusVariant(doc.status)}>{DOC_STATUS_LABELS[doc.status] ?? doc.status}</Badge>
                    </TableCell>
                  </TableRow>
                  {open && <ItemSubRows items={objItems} objectOwnership={doc.ownership} layout={["blank", "name", "blank", "blank", "amount", "ownership", "blank"]} />}
                  </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      )}

      <Drawer open={!!selectedId} onClose={() => router.push(urlWith({ view: null, id: null }))} title={detail?.document.id ?? "載入中…"}>
        {detail && (
          <div className="space-y-6 text-sm">
            <DocumentPreview detail={detail} />
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">狀態</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={statusVariant(detail.document.status)}>{DOC_STATUS_LABELS[detail.document.status]}</Badge>
                <Badge variant="outline">
                  歸屬:
                  {documentOwnershipLabel({
                    ...detail.document,
                    ownershipScope: detail.fields.find((f) => f.fieldKey === "ownership_scope")?.value ?? null,
                  })}
                </Badge>
                {detail.document.processingJob && (
                  <span className="font-mono text-xs text-muted-foreground">
                    {STAGE_LABELS[detail.document.processingJob.stageKey] ?? detail.document.processingJob.stageKey}
                  </span>
                )}
              </div>
              {/* 2026-12-08:覆核只留 /review 工作台一個入口,這裡改成連過去並選中這份(/review 用 ?doc=)。 */}
              {detail.document.status === "review" && (
                <Link
                  href={`/review?doc=${detail.document.id}`}
                  className="mt-3 flex h-9 w-full items-center justify-center border border-brand bg-brand text-sm font-semibold text-on-brand no-underline hover:opacity-90"
                >
                  前往覆核 →
                </Link>
              )}
            </section>

            {(detail.document.amountCents ?? 0) > 0 && <InstallmentSection documentId={detail.document.id} />}

            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">擷取欄位</h3>
              <table className="w-full">
                <tbody>
                  {detail.fields.map((f) => (
                    <tr key={f.id} className="border-b border-border last:border-0">
                      <td className="w-1/3 py-1.5 pr-3 align-top text-xs text-muted-foreground">{fieldLabel(f.fieldKey, f.label)}</td>
                      <td className="py-1.5">
                        <FieldValue fieldKey={f.fieldKey} value={f.value} currency={detail.document.currency} />
                      </td>
                    </tr>
                  ))}
                  {detail.fields.length === 0 && (
                    <tr>
                      <td className="py-2 text-xs text-muted-foreground">沒有擷取到欄位。</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </section>

            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">檔案</h3>
              <div className="mb-1.5 text-xs text-muted-foreground">
                匯入時間:{new Date(detail.document.createdAt).toLocaleString("zh-TW")}
              </div>
              <ul className="space-y-1">
                {detail.files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between text-xs">
                    <span>
                      {f.kind}・{f.originalFileName}
                    </span>
                    <span className="text-muted-foreground">{(f.byteSize / 1024).toFixed(0)} KB</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">物件與品項</h3>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!showItemForm) {
                      setItemForm({ ...EMPTY_ITEM_FORM, ownership: (detail.document.ownership as OwnershipScope) ?? "corp" });
                    }
                    setShowItemForm((v) => !v);
                  }}
                >
                  + 新增品項
                </Button>
              </div>

              {/* 2026-09-29:物件 = 一筆消費。這份文件還沒有物件時,新增品項會先建物件(發票明細自動成為品項)。
                  品項歸屬預設跟發票,選不同歸屬就是混合歸屬(月報表依品項拆分小計)。 */}
              {showItemForm && (
                <div className="mb-3 border border-border bg-nav-sub p-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <Field label="品名">
                      <Input
                        value={itemForm.summary}
                        onChange={(e) => setItemForm((f) => ({ ...f, summary: e.target.value }))}
                        placeholder="例:Nintendo Switch 主機"
                        className="w-48"
                      />
                    </Field>
                    <Field label="小計(元,折扣填負數)">
                      <Input type="number" value={itemForm.amount} onChange={(e) => setItemForm((f) => ({ ...f, amount: e.target.value }))} className="w-28" />
                    </Field>
                    <Field label="歸屬">
                      <select
                        value={itemForm.ownership}
                        onChange={(e) => setItemForm((f) => ({ ...f, ownership: e.target.value as OwnershipScope }))}
                        className="h-9 border border-input bg-background px-2 text-sm"
                      >
                        {(Object.keys(OWNERSHIP_LABELS) as OwnershipScope[]).map((k) => (
                          <option key={k} value={k}>
                            {OWNERSHIP_LABELS[k]}
                            {k === detail.document.ownership ? "(跟發票)" : ""}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Button size="sm" disabled={submittingItem || !itemForm.summary.trim() || !itemForm.amount} onClick={addItem}>
                      儲存
                    </Button>
                  </div>
                </div>
              )}

              {(detail.purchaseLinks.length > 0 || detail.assetLinks.length > 0) && (
                <ul className="space-y-1 text-xs">
                  {detail.purchaseLinks.map((l) => (
                    <li key={`p-${l.purchaseId}`} className="flex items-center justify-between">
                      <span>
                        <button type="button" className="font-mono text-primary hover:underline" onClick={() => router.push(`/documents?view=purchase&id=${l.purchaseId}`)}>
                          物件 {l.purchaseId}
                        </button>
                        <span className="ml-1.5">{l.summary ?? ""}</span>
                        <span className="ml-2 text-muted-foreground">
                          {l.relationKind === "primary" ? "主文件" : l.relationKind === "supporting" ? "附件" : l.relationKind}・{l.linkedBy}
                        </span>
                      </span>
                      {l.amountCents != null && (
                        <span className="text-muted-foreground">
                          {formatCents(l.amountCents, { currency: l.currency })}
                        </span>
                      )}
                    </li>
                  ))}
                  {detail.assetLinks.map((l) => (
                    <li key={`a-${l.assetId}`} className="flex items-center justify-between">
                      <span>
                        {l.name ?? l.assetId}
                        <span className="ml-2 text-muted-foreground">
                          {l.relationKind}・{l.linkedBy}
                        </span>
                      </span>
                      {l.amountCents != null && (
                        <span className="text-muted-foreground">
                          {formatCents(l.amountCents, { currency: l.currency })}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {detail.purchaseLinks.length === 0 && detail.assetLinks.length === 0 && !showItemForm && (
                <p className="text-xs text-muted-foreground">還不屬於任何物件(到覆核頁「合併到物件」,或按「新增品項」建立)。</p>
              )}
            </section>

            {/* 進階／稽核 —— 2026-09-16,依 v8 設計稿分層對齊:預設只顯示上面的結論(狀態／
                擷取欄位／檔案／關聯),OCR 信心分數逐欄拆解、完整處理歷程、稽核日誌這些深度
                除錯資訊收進這個展開區,不跟結論一起攤開(對照 DESIGN_REVIEW_...v7 第 2 節 /
                DESIGN_REVIEW_...v8 額外確認項目)。 */}
            <section className="border-t border-border pt-4">
              <button
                type="button"
                onClick={() => setAuditOpen((v) => !v)}
                className="text-xs font-semibold uppercase tracking-widest text-muted-foreground hover:text-foreground"
              >
                {auditOpen ? "收起進階明細 −" : "展開進階明細 ＋"}
              </button>

              {auditOpen && (
                <div className="mt-3 space-y-5">
                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      OCR 信心分數與來源
                    </h4>
                    <table className="w-full">
                      <tbody>
                        {detail.fields.map((f) => (
                          <tr key={`conf-${f.id}`} className="border-b border-border last:border-0">
                            <td className="w-1/4 py-1.5 pr-3 text-xs text-muted-foreground">{fieldLabel(f.fieldKey, f.label)}</td>
                            <td className="py-1.5">
                              <Badge variant={confidenceVariant(f.confidence)}>
                                {f.confidence != null ? `${f.confidence}%` : "—"}
                              </Badge>
                              {f.isUserConfirmed && (
                                <span className="ml-2 text-xs text-muted-foreground">人工確認</span>
                              )}
                            </td>
                            <td className="py-1.5 text-xs text-muted-foreground">
                              {f.extractionSource}
                              {f.sourceNote ? `・${f.sourceNote}` : ""}
                            </td>
                          </tr>
                        ))}
                        {detail.fields.length === 0 && (
                          <tr>
                            <td className="py-2 text-xs text-muted-foreground">沒有擷取欄位可拆解。</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      處理歷程
                    </h4>
                    <ul className="space-y-1.5 text-xs">
                      {detail.processingJobs.map((job) => (
                        <li key={job.id} className="flex flex-wrap items-center gap-2">
                          <Badge variant={jobStatusVariant(job.status)}>
                            {STAGE_LABELS[job.stageKey] ?? job.stageKey}
                          </Badge>
                          <span className="text-muted-foreground">
                            第 {job.attemptCount}/{job.maxAttempts} 次嘗試・{new Date(job.createdAt).toLocaleString("zh-TW")}
                          </span>
                          {job.errorMessage && <span className="text-destructive">{job.errorMessage}</span>}
                        </li>
                      ))}
                      {detail.processingJobs.length === 0 && (
                        <li className="text-muted-foreground">沒有處理紀錄。</li>
                      )}
                    </ul>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      稽核日誌
                    </h4>
                    {activity === null && <div className="text-xs text-muted-foreground">載入中…</div>}
                    {activity !== null && activity.length === 0 && (
                      <div className="text-xs text-muted-foreground">沒有稽核紀錄。</div>
                    )}
                    {activity !== null && activity.length > 0 && (
                      <ul className="space-y-1.5 text-xs">
                        {activity.map((a) => (
                          <li key={a.id} className="flex flex-wrap items-center gap-2">
                            <span className="text-muted-foreground">{new Date(a.createdAt).toLocaleString("zh-TW")}</span>
                            <span>{a.text}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </Drawer>
    </>
  );
}

// --- 依購買案 ---

// 詳情 Drawer 頂部直接看 PDF(2026-09-26)—— 優先裁切轉正後的 normalized_pdf(API 的 /file
// 預設順序),另附開新視窗看顯示檔、看原始掃描檔兩個連結。
// 2026-09-28:原始檔只留 NAS(storage='local')時不內嵌原檔,改顯示 NAS 位置;遷移期間 R2 上還有
// normalized_pdf 顯示檔的舊文件照舊內嵌顯示檔,下方附 NAS 位置。
function DocumentPreview({ detail }: { detail: DocumentDetail }) {
  const original = detail.files.find((f) => f.kind === "original" && f.isCurrent);
  const normalized = detail.files.find((f) => f.kind === "normalized_pdf" && f.isCurrent && f.storage !== "local");
  const originalIsLocal = original?.storage === "local";
  const display = originalIsLocal ? normalized : (normalized ?? original);
  if (!display && !originalIsLocal) return null;
  const src = `${API_BASE}/api/documents/${detail.document.id}/file`;
  return (
    <section className="space-y-2">
      {display && (
        <div>
          <div className="border border-border">
            {display.mimeType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt={display.originalFileName} className="max-h-[520px] w-full object-contain" />
            ) : (
              <iframe src={src} title={display.originalFileName} className="h-[520px] w-full" />
            )}
          </div>
          <div className="mt-1.5 flex justify-end gap-4 text-xs">
            <a href={src} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              開新視窗
            </a>
            {normalized && original && !originalIsLocal && (
              <a href={`${src}?kind=original`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                看原始掃描檔
              </a>
            )}
          </div>
        </div>
      )}
      {originalIsLocal && original && <NasLocation file={original} localRoot={detail.localRoot} />}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={null}>
      <DocumentsRoot />
    </Suspense>
  );
}

// 分期付款(2026-11-28,SPEC_cards-page_20261128.md)——發票一鍵設為分期:跳到 /cards 帶入商家、金額、歸屬。
// 已設過的列出卡片與進度。分期只看現金流,不影響這張發票的支出計算。
function InstallmentSection({ documentId }: { documentId: string }) {
  const [plans, setPlans] = useState<InstallmentPlanRow[] | null>(null);
  useEffect(() => {
    setPlans(null);
    apiFetch<{ installments: InstallmentPlanRow[] }>(`/api/cards/installments?documentId=${encodeURIComponent(documentId)}`)
      .then((d) => setPlans(d.installments))
      .catch(() => setPlans([]));
  }, [documentId]);
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">分期付款</h3>
      {plans?.map((p) => (
        <div key={p.id} className="mb-1 text-xs">
          <Link href={`/cards?card=${p.seriesId}`} className="text-primary hover:underline">
            {p.merchant} · {p.periodCount} 期
          </Link>{" "}
          <span className="text-muted-foreground">
            {INSTALLMENT_STATE_LABELS[p.progress.state]}
            {p.progress.state === "active" ? `(${p.progress.billedCount}/${p.periodCount},餘 ${formatCents(p.progress.remainingCents)})` : ""}
          </span>
        </div>
      ))}
      {plans && !plans.length && (
        <Link href={`/cards?newInstallment=${encodeURIComponent(documentId)}`} className="text-xs text-primary hover:underline">
          設為分期 →
        </Link>
      )}
    </section>
  );
}

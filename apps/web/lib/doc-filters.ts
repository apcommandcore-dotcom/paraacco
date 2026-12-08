import type { DocumentRow } from "@/lib/api";

// 處理中心 NO FIELDS 的判斷式(2026-12-08,CODE_TASK_overview-months-inbox-slim_20261208.md)——
// pipeline 已結束(review / archived),而且供應商(vendorId、主檔名稱、OCR 店名)和金額(amountCents)都是空的。
// 總覽 KPI(components/overview-kpis.tsx,2026-12-08 起取代處理中心)與 documents/page.tsx 的 ?missing=fields 共用,兩邊筆數一致。
export function isMissingFields(doc: DocumentRow): boolean {
  if (doc.status !== "review" && doc.status !== "archived") return false;
  const noVendor = !doc.vendorId && !(doc.vendorName ?? "").trim() && !(doc.vendorNameRaw ?? "").trim();
  return noVendor && doc.amountCents == null;
}

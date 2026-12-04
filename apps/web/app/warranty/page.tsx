// 保固與訂閱(2026-09-07 補完設計落差任務書任務 3)—— 列表依到期日排序、即將到期用警示色,
// 支援新增/編輯/刪除。狀態(使用中/即將到期/已過期)是後端即時算的(見
// apps/api/src/routes/warranty.ts),這裡直接顯示,不重算。
//
// 2026-09-10 資產欄位對齊任務書任務 2:支援從資產詳情頁跳轉過來——
// ?entityId=<assetId> 篩選只看該資產掛的紀錄(對應「點保固狀態導到這裡」);
// ?newEntityType=asset&newEntityId=<assetId>&newOwnership=<scope> 預先帶入新增表單並
// 自動展開(對應「還沒有保固紀錄時顯示 + 新增保固」)。
//
// 2026-09-26(migration 0008):擴充成「保固、訂閱與定期繳費」——水電、網路、瓦斯、勞健保、稅金
// 等定期繳交費用放在同一頁(type='recurring_bill'),加細分類、金額、繳費方式、用戶號碼欄位,
// 頂部分頁篩選類型;定期繳費/訂閱列有「已繳」按鈕,把到期日推到下一期(API: POST /:id/advance)。
//
// 2026-09-29(CODE_TASK_recurring-bills-single-page_20260929_V1.01.md 2.3):改回「保固與訂閱」——定期繳費搬到
// /recurring「定期繳費」;分頁只剩 全部/訂閱/保固,類型下拉拿掉定期繳費,分類只留軟體/硬體/其他。
// 訂閱(例 Claude Pro)不算定期繳費,留在這頁。
//
// 2026-11-19:訂閱也併入 /recurring(分類「訂閱/軟體」),這頁改名「設備保固」——只列 type='warranty' 與物件品項的保固;
// 拿掉類型分頁、類型/分類/週期/繳費方式/用戶號碼欄位與「已繳」。
//
// 2026-12-04(CODE_TASK_remove-warranty-nav_20261204.md):導覽列拿掉「設備保固」,這個舊路由只做轉址,舊書籤仍然可用。
// 上面是歷史紀錄;舊版頁面見 git 歷史(commit 7000b21 的 apps/web/app/warranty/page.tsx)。
import { redirect } from "next/navigation";

export default function WarrantyPage() {
  redirect("/documents");
}

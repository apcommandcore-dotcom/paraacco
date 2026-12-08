#!/usr/bin/env python3
"""自動歸檔門檻試算(唯讀)—— CODE_TASK_slim-round3-combined_20261208.md 步驟 E。

只對正式 D1 下 SELECT(經 `npx wrangler d1 execute paraacco-db --remote`),不寫任何資料。
結果寫到 --out 指定的資料夾:summary.json、thresholds.md、samples.md、near_miss.md、sql_executed.sql。

候選條件(全部成立才算「可自動歸檔」):
  C1 供應商已建檔   documents.vendor_id IS NOT NULL
  C2 金額有值       documents.amount_cents IS NOT NULL
  C3 日期有值       COALESCE(invoice_date, doc_date) IS NOT NULL
  C4 非疑似重複     duplicate_of_document_id IS NULL 且沒有 dup_candidate 通知指向它
  C5 歸屬已確定     NOT (ownership='corp' AND ownership_confirmed=0)  ←「公司(未確認)」
  C6 信心分數 ≥ 門檻
信心分數兩種都算:
  ocr   = documents.ocr_confidence(calculateOverallConfidence 加權平均,0–100)
  field = 金額/日期兩個擷取欄位 confidence 的最小值(document_extracted_fields,0–100;
          注意 OCR provider 給的是固定基準值 Gemini 90 / CF 60,不是逐欄真實信心)

用法(在 repo 根目錄):
  python3 scripts/auto-archive-dryrun/dryrun.py --out <資料夾>
"""

import argparse
import json
import random
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
API_DIR = REPO / "apps" / "api"
THRESHOLDS = [70, 80, 90, 95]
SEED = 20261208
EXECUTED: list[str] = []

COND_LABELS = {
    "C1": "供應商未建檔(vendor_id 空)",
    "C2": "金額空",
    "C3": "發票/帳單日期空",
    "C4": "疑似重複",
    "C5": "歸屬未確定(公司(未確認))",
    "C6": "信心分數低於門檻",
}


def q(sql: str) -> list[dict]:
    s = sql.strip()
    assert re.match(r"(?is)^\s*(select|with)\b", s), "只允許 SELECT"
    EXECUTED.append(s)
    out = subprocess.run(
        ["npx", "wrangler", "d1", "execute", "paraacco-db", "--remote", "--json", "--command", s],
        cwd=API_DIR, capture_output=True, text=True, check=True,
    ).stdout
    return json.loads(out)[0]["results"]


SQL_DOCS = """
SELECT d.id, d.ownership, d.ownership_confirmed, d.vendor_id, v.name AS vendor_name, d.vendor_name_raw,
       d.amount_cents, d.currency, d.invoice_date, d.doc_date, d.duplicate_of_document_id,
       d.ocr_confidence, d.created_at,
       (SELECT MIN(f.confidence) FROM document_extracted_fields f
         WHERE f.document_id = d.id AND f.field_key IN ('amountCents','invoiceDate')) AS field_conf,
       EXISTS(SELECT 1 FROM notifications n WHERE n.type='dup_candidate' AND n.entity_id = d.id) AS dup_notified
FROM documents d LEFT JOIN vendors v ON v.id = d.vendor_id
WHERE d.status = 'review'
"""


def conds(d: dict, score_key: str, th: int) -> dict:
    sc = d[score_key]
    return {
        "C1": d["vendor_id"] is not None,
        "C2": d["amount_cents"] is not None,
        "C3": (d["invoice_date"] or d["doc_date"]) is not None,
        "C4": d["duplicate_of_document_id"] is None and not d["dup_notified"],
        "C5": not (d["ownership"] == "corp" and not d["ownership_confirmed"]),
        "C6": sc is not None and sc >= th,
    }


def owner_label(d):
    if d["ownership"] == "corp" and not d["ownership_confirmed"]:
        return "公司(未確認)"
    return {"corp": "公司", "per": "個人", "advance": "代墊", "custody": "保管"}.get(d["ownership"], d["ownership"])


def money(c):
    return "—" if c is None else f"{c/100:,.0f}"


PASS_LABELS = {"C1": "供應商已建檔", "C2": "金額有值", "C3": "發票/帳單日期有值", "C4": "非疑似重複", "C5": "歸屬已確定"}

AMT_RE = re.compile(r"(?:NT\$?|\$|總計|合計|總額|金額|應付|應繳|Total)[^\d\n]{0,6}([\d,]+(?:\.\d+)?)", re.I)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    out = Path(ap.parse_args().out)
    out.mkdir(parents=True, exist_ok=True)

    docs = q(SQL_DOCS)
    total = len(docs)
    nofields = sum(1 for d in docs if d["vendor_name_raw"] is None and d["amount_cents"] is None)
    cond_pass = {k: sum(1 for d in docs if conds(d, "ocr_confidence", 0)[k]) for k in ["C1", "C2", "C3", "C4", "C5"]}
    base_ok = [d for d in docs if all(v for k, v in conds(d, "ocr_confidence", 0).items() if k != "C6")]

    summary = {"review_total": total, "no_fields": nofields, "cond_pass_counts": cond_pass, "c1_to_c5_all_pass": len(base_ok), "by_score": {}}
    md = [f"# 門檻試算(待覆核 {total} 份;C1–C5 全部成立 {len(base_ok)} 份)\n"]
    md.append("| 條件 | 成立份數 |\n|---|---|")
    for k, n in cond_pass.items():
        md.append(f"| {k} {PASS_LABELS[k]} | {n} |")
    md.append("")

    rng = random.Random(SEED)
    samples_md = ["# 抽樣(每門檻隨機 10 份,seed=20261208,分數用 field_conf;ocr_confidence 在任何門檻都是 0 份)\n"]
    sample_ids: dict[int, list[dict]] = {}

    for score_key in ["ocr_confidence", "field_conf"]:
        md.append(f"## 分數 = {score_key}\n")
        md.append("| 門檻 | 符合份數 | 佔待覆核 | 金額合計(TWD) | 外幣份數 |\n|---|---|---|---|---|")
        per = {}
        for th in THRESHOLDS:
            ok = [d for d in docs if all(conds(d, score_key, th).values())]
            twd = sum(d["amount_cents"] for d in ok if (d["currency"] or "TWD") == "TWD")
            fx = sum(1 for d in ok if (d["currency"] or "TWD") != "TWD")
            per[th] = {"count": len(ok), "pct": round(len(ok) / total * 100, 1) if total else 0, "twd_cents": twd, "fx": fx,
                       "by_owner": Counter(owner_label(d) for d in ok),
                       "by_month": Counter((d["invoice_date"] or d["doc_date"])[:7] for d in ok)}
            md.append(f"| {th} | {len(ok)} | {per[th]['pct']}% | NT${money(twd)} | {fx} |")
            if score_key == "field_conf":
                sample_ids[th] = rng.sample(ok, min(10, len(ok)))
        md.append("")
        for th in THRESHOLDS:
            p = per[th]
            if p["count"]:
                md.append(f"- 門檻 {th}:歸屬 " + "、".join(f"{k} {v}" for k, v in p["by_owner"].most_common())
                          + ";月份 " + "、".join(f"{k} {v}" for k, v in sorted(p["by_month"].items(), reverse=True)))
        md.append("")
        summary["by_score"][score_key] = {th: {k: (dict(v) if isinstance(v, Counter) else v) for k, v in p.items()} for th, p in per.items()}

    # 抽樣:抓 OCR 原文(document_fts.extracted_text)裡的金額字樣
    all_ids = sorted({d["id"] for lst in sample_ids.values() for d in lst})
    texts = {}
    if all_ids:
        idlist = ",".join(f"'{i}'" for i in all_ids)
        for r in q(f"SELECT document_id, extracted_text FROM document_fts WHERE document_id IN ({idlist})"):
            texts[r["document_id"]] = r["extracted_text"] or ""
    for th in THRESHOLDS:
        samples_md.append(f"## 門檻 {th}(抽 {len(sample_ids[th])} 份)\n")
        samples_md.append("| DOC | 供應商 | 金額 | 日期 | 歸屬 | ocr / field 信心 | OCR 原文金額字樣 | 檢查 |\n|---|---|---|---|---|---|---|---|")
        for d in sorted(sample_ids[th], key=lambda x: x["id"]):
            t = texts.get(d["id"], "")
            hits = [m.group(1) for m in AMT_RE.finditer(t)][:4]
            nums = {h.replace(",", "").split(".")[0] for h in hits}
            amt = str(d["amount_cents"] // 100) if d["amount_cents"] is not None else None
            flag = []
            if not t:
                flag.append("無 OCR 原文")
            elif amt and amt not in t.replace(",", ""):
                flag.append("⚠ 金額不在原文")
            elif amt and nums and amt not in nums:
                flag.append("△ 金額不是總計字樣")
            if d["vendor_name"] and d["vendor_name_raw"] and d["vendor_name"][:2] not in d["vendor_name_raw"]:
                flag.append("△ 主檔名≠原文名")
            samples_md.append(
                f"| {d['id']} | {d['vendor_name'] or d['vendor_name_raw']} | {money(d['amount_cents'])}{'' if (d['currency'] or 'TWD')=='TWD' else ' '+d['currency']} | "
                f"{d['invoice_date'] or d['doc_date']} | {owner_label(d)} | {d['ocr_confidence']} / {d['field_conf']} | "
                f"{'、'.join(hits) or '—'} | {'、'.join(flag) or 'OK'} |")
        samples_md.append("")

    # 差一個條件就符合(各門檻都算,分數用 ocr_confidence)
    nm = ["# 差一個條件就符合(分數 = field_conf)\n"]
    summary["near_miss"] = {}
    for th in THRESHOLDS:
        c = Counter()
        for d in docs:
            fails = [k for k, v in conds(d, "field_conf", th).items() if not v]
            if len(fails) == 1:
                c[fails[0]] += 1
        summary["near_miss"][th] = dict(c)
        nm.append(f"## 門檻 {th}\n\n| 名次 | 只差這一條 | 份數 |\n|---|---|---|")
        for i, (k, n) in enumerate(c.most_common(5), 1):
            nm.append(f"| {i} | {COND_LABELS[k]} | {n} |")
        nm.append("")
    # 只差「供應商建檔」:C2–C5 都成立、field_conf ≥ 90,但 C1 不成立 → 依原文供應商名稱排名
    only_vendor = [d for d in docs if (lambda c: not c["C1"] and all(c[k] for k in ["C2", "C3", "C4", "C5", "C6"]))(conds(d, "field_conf", 90))]
    top_v = Counter((d["vendor_name_raw"] or "(無名稱)") for d in only_vendor)
    summary["only_missing_vendor_at90"] = {"count": len(only_vendor), "distinct_vendors": len(top_v), "top20": top_v.most_common(20)}
    nm.append(f"## 只差供應商建檔(門檻 90,其他條件都成立):{len(only_vendor)} 份,{len(top_v)} 個原文供應商名稱\n")
    nm.append("| 原文供應商名稱 | 份數 |\n|---|---|")
    for k, n in top_v.most_common(20):
        nm.append(f"| {k} | {n} |")
    nm.append("")
    # 不看信心分數時,C1–C5 各自不成立的份數(一份可能多條)
    fail_any = Counter(k for d in docs for k, v in conds(d, "field_conf", 0).items() if not v and k != "C6")
    summary["fail_counts_c1_c5"] = dict(fail_any)
    nm.append("## C1–C5 各自不成立份數(不看分數;一份可能同時多條)\n\n| 條件 | 不成立份數 |\n|---|---|")
    for k, n in fail_any.most_common():
        nm.append(f"| {COND_LABELS[k]} | {n} |")
    nm.append("")
    # 分數分佈(C1–C5 全部成立的那批)
    dist = Counter(d["ocr_confidence"] for d in base_ok)
    summary["c1_to_c5_ocr_conf_dist"] = {str(k): v for k, v in sorted(dist.items())}
    fdist = Counter(d["field_conf"] for d in base_ok)
    summary["c1_to_c5_field_conf_dist"] = {str(k): v for k, v in sorted(fdist.items(), key=lambda x: (x[0] is None, x[0] or 0))}

    (out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2))
    (out / "thresholds.md").write_text("\n".join(md))
    (out / "samples.md").write_text("\n".join(samples_md))
    (out / "near_miss.md").write_text("\n".join(nm))
    (out / "sql_executed.sql").write_text(";\n\n".join(EXECUTED) + ";\n")
    print(json.dumps({k: summary[k] for k in ["review_total", "no_fields", "cond_pass_counts", "c1_to_c5_all_pass", "near_miss", "only_missing_vendor_at90", "fail_counts_c1_c5", "c1_to_c5_ocr_conf_dist", "c1_to_c5_field_conf_dist"]}, ensure_ascii=False, indent=1))
    for sk in summary["by_score"]:
        print(sk, {th: (v["count"], v["pct"], v["twd_cents"] // 100) for th, v in summary["by_score"][sk].items()})


if __name__ == "__main__":
    main()

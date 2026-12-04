#!/usr/bin/env python3
"""
把在 dashboard（手機）上改的閱讀狀態與 device 寫回 Calibre。

流程：git pull 取得最新的 status_overrides.json → 逐本寫入 Calibre 的 #status、#tags（device）欄位
→ 清空 status_overrides.json → 重新匯出 dashboard → commit + push。

Calibre 必須先關閉（calibredb 在 GUI 開著時無法寫入）。
用 --dry-run 只列出會改什麼，不寫入。
"""
import argparse
import json
import sqlite3
import subprocess
import sys
from pathlib import Path

DASHBOARD_DIR = Path(__file__).parent
OVERRIDES = DASHBOARD_DIR / "status_overrides.json"
LIBRARY_PATH = "/Users/kyechen/MEGA/MEGAsync/calibre library"
CALIBREDB = "/Applications/calibre 6.1.app/Contents/MacOS/calibredb"
STATUS_VALUES = {"reading", "TBR", "reread", "read", "skim", "DNF", "pending", ""}


def git(*args):
    return subprocess.run(["git", "-C", str(DASHBOARD_DIR), *args], capture_output=True, text=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    r = git("pull", "--ff-only", "-q")
    if r.returncode != 0:
        sys.exit("git pull 失敗：\n" + r.stderr)

    data = json.loads(OVERRIDES.read_text(encoding="utf-8")) if OVERRIDES.exists() else {}
    if not data:
        print("沒有待同步的狀態改動。")
        return

    db = sqlite3.connect(f"file:{LIBRARY_PATH}/metadata.db?mode=ro", uri=True)
    plan, skipped = [], []
    for bid, o in sorted(data.items(), key=lambda kv: kv[1].get("at", "")):
        row = db.execute("SELECT title FROM books WHERE id = ?", (int(bid),)).fetchone()
        if not row:
            skipped.append(f"id {bid}《{o.get('title')}》：書庫裡找不到（可能已刪除）")
            continue
        if "status" in o:
            if o["status"] in STATUS_VALUES:
                plan.append((bid, row[0], "status", o["status"]))
            else:
                skipped.append(f"id {bid}《{row[0]}》：不認得的狀態「{o['status']}」")
        if "device" in o:
            plan.append((bid, row[0], "tags", ",".join(o["device"])))
    db.close()

    for bid, title, field, value in plan:
        label = "device" if field == "tags" else "狀態"
        print(f"  {title}：{label} → {value or '（清除）'}")
    for s in skipped:
        print("  略過：" + s)
    if a.dry_run:
        return

    if subprocess.run(["pgrep", "-x", "calibre"], capture_output=True).returncode == 0:
        sys.exit("錯誤：Calibre 正在執行，請先關閉 Calibre 再同步。")

    failed = []
    for bid, title, field, value in plan:
        r = subprocess.run([CALIBREDB, "--library-path", LIBRARY_PATH, "set_custom", field, bid, value],
                           capture_output=True, text=True)
        if r.returncode != 0:
            failed.append((bid, title, r.stderr.strip()[-200:]))
    if failed:
        # 失敗的保留在檔案裡，下次再同步
        print("以下寫入失敗，保留在 status_overrides.json：")
        for f in failed:
            print("  ", f)
    keep = {bid: data[bid] for bid, _, _ in failed}
    done = len({p[0] for p in plan}) - len(keep)
    OVERRIDES.write_text(json.dumps(keep, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    subprocess.run([sys.executable, str(DASHBOARD_DIR / "export_dashboard.py")], check=True)
    git("add", "-A")
    r = git("commit", "-q", "-m", f"同步手機上的改動（{done} 本）")
    if r.returncode == 0:
        r = git("push", "-q")
        if r.returncode != 0:
            sys.exit("git push 失敗：\n" + r.stderr)
    print(f"已寫回 Calibre {done} 本，dashboard 已更新並推送。")


if __name__ == "__main__":
    main()

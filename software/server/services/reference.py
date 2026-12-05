"""自动选一个参照物，再用盲人自己的身体把位置说出来。"""

from typing import Any, Dict

DIRECTIONS = {"左侧", "左前方", "正前方", "右前方", "右侧"}
SHELF = {"货架", "柜子"}
TABLE = {"桌子", "台面", "平面"}
WINDOW = {"窗子", "窗户", "窗"}
SLOTS = {"最左", "靠左", "中间", "靠右", "最右"}
ROWS = {
    "手高这一层": "手高这一排",
    "再高一层": "再高一排",
    "再矮一层": "再矮一排",
    "最上面": "最上面一排",
    "最下面": "最下面一排",
    "手高这一排": "手高这一排",
    "再高一排": "再高一排",
    "再矮一排": "再矮一排",
}


def choose_reference(parsed: Dict[str, Any]) -> str:
    """桌子、货架、窗子里选一个站得住的。没有就只用身体方向。"""
    data = parsed or {}
    anchor = str(data.get("anchor") or "").strip()
    scene = str(data.get("scene") or "")
    if anchor in WINDOW or (anchor not in SHELF and anchor not in TABLE and "窗" in scene):
        return "window"
    if anchor in SHELF:
        return "shelf"
    if anchor in TABLE:
        return "table"
    return "body"


def place_clause(parsed: Dict[str, Any]) -> str:
    """一句里的位置。不说「旁边有什么」。"""
    data = parsed or {}
    kind = choose_reference(data)
    direction = str(data.get("direction") or "")
    face = f"在你{direction}" if direction in DIRECTIONS else ""
    anchor = str(data.get("anchor") or "").strip()
    slot = str(data.get("slot") or "").strip()
    side = slot if slot in SLOTS else ""
    if kind == "shelf":
        row = ROWS.get(str(data.get("level") or "").strip(), "")
        try:
            index = int(data.get("place_index") or 0)
        except (TypeError, ValueError):
            index = 0
        count = f"从你左手边数第{index}个" if 1 <= index <= 6 else side
        name = anchor if anchor in SHELF else "货架"
        holder = f"{face}的{name}" if face else name
        return "，".join(part for part in (holder, row, count) if part)
    if kind == "table":
        level = str(data.get("level") or "").strip()
        edge = level if level in {"靠近你这一侧", "靠里"} else "靠近你这一侧"
        name = anchor if anchor in TABLE else "桌子"
        holder = f"{face}的{name}" if face else name
        return "，".join(part for part in (holder, edge, side) if part)
    if kind == "window":
        holder = f"{face}的窗子" if face else "窗子"
        return "，".join(part for part in (holder, side) if part)
    return face

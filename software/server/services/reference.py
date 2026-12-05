"""按眼前那个东西的形状选参照，再用身体把位置说出来。

货架、桌子、窗子只是例子。叫得出名字、站得住、手能摸到的，都按同一套形状来说。
"""

import re
from typing import Any, Dict

DIRECTIONS = {"左侧", "左前方", "正前方", "右前方", "右侧"}
SLOTS = {"最左", "靠左", "中间", "靠右", "最右"}
ROW_LEVELS = {
    "手高这一层": "手高这一排",
    "再高一层": "再高一排",
    "再矮一层": "再矮一排",
    "最上面": "最上面一排",
    "最下面": "最下面一排",
    "手高这一排": "手高这一排",
    "再高一排": "再高一排",
    "再矮一排": "再矮一排",
}
SURFACE_LEVELS = {"靠近你这一侧", "靠里"}
EMPTY_ANCHORS = {"", "空", "无", "没有", "未确定", "未知", "none", "null"}
ROW_WORD = re.compile(r"架|柜|橱|排架|货架|层架")
SURFACE_WORD = re.compile(r"桌|台|平面|床|沙发|几")


def clean_anchor(value: Any) -> str:
    text = str(value or "").strip()
    text = re.sub(r"(旁边|附近|边上|那里|这儿)$", "", text).strip()
    if text.lower() in EMPTY_ANCHORS or text in EMPTY_ANCHORS:
        return ""
    if len(text) > 8:
        return ""
    return text


def choose_reference(parsed: Dict[str, Any]) -> str:
    """rowed 能数排和从左手边数；surface 只说近侧；landmark 用它自己的名字；都没有就只用身体方向。"""
    data = parsed or {}
    anchor = clean_anchor(data.get("anchor"))
    level = str(data.get("level") or "").strip()
    try:
        index = int(data.get("place_index") or 0)
    except (TypeError, ValueError):
        index = 0
    if not anchor and level not in ROW_LEVELS and level not in SURFACE_LEVELS and not (1 <= index <= 6):
        return "body"
    rowed = bool(ROW_WORD.search(anchor))
    surface = bool(SURFACE_WORD.search(anchor))
    if surface and not rowed:
        return "surface"
    if rowed or (1 <= index <= 6 and not surface):
        return "rowed"
    if level in SURFACE_LEVELS:
        return "surface"
    if anchor:
        return "landmark"
    if level in ROW_LEVELS:
        return "rowed"
    return "body"


def place_clause(parsed: Dict[str, Any]) -> str:
    """一句里的位置。不说「旁边有什么」。名字用眼前这个东西自己的名字。"""
    data = parsed or {}
    kind = choose_reference(data)
    direction = str(data.get("direction") or "")
    face = f"在你{direction}" if direction in DIRECTIONS else ""
    anchor = clean_anchor(data.get("anchor"))
    slot = str(data.get("slot") or "").strip()
    side = slot if slot in SLOTS else ""
    if kind == "rowed":
        row = ROW_LEVELS.get(str(data.get("level") or "").strip(), "")
        try:
            index = int(data.get("place_index") or 0)
        except (TypeError, ValueError):
            index = 0
        count = f"从你左手边数第{index}个" if 1 <= index <= 6 else side
        name = anchor or "这一排"
        holder = f"{face}的{name}" if face else name
        return "，".join(part for part in (holder, row, count) if part)
    if kind == "surface":
        level = str(data.get("level") or "").strip()
        edge = level if level in SURFACE_LEVELS else "靠近你这一侧"
        name = anchor or "这个平面"
        holder = f"{face}的{name}" if face else name
        return "，".join(part for part in (holder, edge, side) if part)
    if kind == "landmark":
        holder = f"{face}的{anchor}" if face else anchor
        return "，".join(part for part in (holder, side) if part)
    return face

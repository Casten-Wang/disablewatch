"""模型认出参照物，软件只限定哪种说法能说出口。

名字不参与分类。模型看图后填写 reference_form：排、平面、地标、无。
没填时，只根据它已经填上的排数、层和左右来收，不靠物体名字猜。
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
FORMS = {
    "排": "rowed",
    "平面": "surface",
    "地标": "landmark",
    "无": "body",
}
FORM_NAME = {kind: name for name, kind in FORMS.items()}


def clean_anchor(value: Any) -> str:
    text = str(value or "").strip()
    text = re.sub(r"(旁边|附近|边上|那里|这儿)$", "", text).strip()
    if text.lower() in EMPTY_ANCHORS or text in EMPTY_ANCHORS:
        return ""
    if len(text) > 8:
        return ""
    return text


def choose_reference(parsed: Dict[str, Any]) -> str:
    """先信模型填的形状，再把不合规则的收成身体方向。"""
    data = parsed or {}
    declared = FORMS.get(str(data.get("reference_form") or "").strip())
    kind = declared or _from_structure(data)
    anchor = clean_anchor(data.get("anchor"))
    level = str(data.get("level") or "").strip()
    slot = str(data.get("slot") or "").strip()
    has_place = bool(anchor) or _row_structure(data) or level in SURFACE_LEVELS or slot in SLOTS
    if kind == "landmark" and not anchor:
        return "body"
    if kind != "body" and not has_place:
        return "body"
    return kind


def limit_form(parsed: Dict[str, Any]) -> str:
    return FORM_NAME[choose_reference(parsed)]


def place_clause(parsed: Dict[str, Any]) -> str:
    """一句里的位置。不说「旁边有什么」。名字用模型认出的那个。"""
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


def _row_structure(data: Dict[str, Any]) -> bool:
    level = str(data.get("level") or "").strip()
    try:
        index = int(data.get("place_index") or 0)
    except (TypeError, ValueError):
        index = 0
    return level in ROW_LEVELS or 1 <= index <= 6


def _from_structure(data: Dict[str, Any]) -> str:
    level = str(data.get("level") or "").strip()
    if _row_structure(data):
        return "rowed"
    if level in SURFACE_LEVELS:
        return "surface"
    if clean_anchor(data.get("anchor")):
        return "landmark"
    return "body"

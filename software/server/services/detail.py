"""问到标签上的一项才说。没读到也要告诉用户下一步怎么配合。"""

import re
from typing import Any, Dict

TOPICS = (
    ("保质期", re.compile(r"保质期|生产日期|到期|有效期")),
    ("牌子", re.compile(r"牌子|品牌|什么牌")),
    ("配料", re.compile(r"配料|成分")),
    ("颜色", re.compile(r"什么色|颜色")),
    ("价格", re.compile(r"多少钱|价格|价签|售价")),
    ("标签", re.compile(r"标签|上面写|写着什么|净含量|规格")),
)
UNREADABLE = {"", "无", "没有", "看不清", "无法识别", "不清楚", "未知"}
KNOWN_DIRECTIONS = {"左侧", "左前方", "正前方", "右前方", "右侧"}


def detail_topic(text: str) -> str:
    spoken = str(text or "")
    for name, pattern in TOPICS:
        if pattern.search(spoken):
            return name
    return ""


def detail_speech(topic: str, parsed: Dict[str, Any]) -> str:
    """每种结果都留下用户还能做的下一步。"""
    asked = topic or "这项"
    data = parsed or {}
    reading = str(data.get("text_reading") or "").strip()
    direction = str(data.get("direction") or "")
    anchor = str(data.get("anchor") or "").strip()
    seen = direction in KNOWN_DIRECTIONS or bool(anchor)
    risk = str(data.get("risk_level") or "").lower()
    prefix = "注意。先停一下。" if risk == "high" else ""
    if not seen:
        body = f"还没看到包装。把要看的那一面转到正前方，再问我{asked}。"
    elif reading in UNREADABLE:
        body = f"{asked}这行没看清。离近一点，或转一下包装，再问我一次。"
    elif not _answers(asked, reading):
        fact = reading[:24].strip("。 ")
        if asked == "保质期":
            body = "这行不像保质期。对准日期再问我一次。"
        else:
            body = f"看到的是{fact}。对准那一行再问我一次。"
    else:
        fact = reading[:40].strip("。 ")
        body = f"{fact}。" if asked in fact else f"{asked}是{fact}。"
    return prefix + body


def _answers(topic: str, reading: str) -> bool:
    if topic == "保质期":
        return bool(re.search(r"\d|年|月|日", reading))
    if topic in {"牌子", "配料", "颜色", "价格", "标签"}:
        return len(reading) >= 2
    return False

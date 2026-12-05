"""两个模型怎么接同一会话。第一句看图，忙的时候新的一句交给模型二。"""

CONFLICT_LINE = "左右对不上，先停一下，用盲杖探一下。"


def route_name(primary_busy: bool, spoken: str) -> str:
    if primary_busy and str(spoken or "").strip():
        return "model2"
    if primary_busy:
        return "drop"
    return "model1"


def speak_this_turn(route: str, turn: int, other_turn: int, conflict: bool) -> bool:
    """晚到、又不打架的那句不再念。打架时这一句改口让人停。"""
    if conflict:
        return True
    if route == "model1" and turn and other_turn > turn:
        return False
    return True

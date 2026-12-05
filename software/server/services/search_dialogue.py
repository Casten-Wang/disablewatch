"""寻找对话语料与确定性控制。模型负责看图，用户负责确认自己已找到。"""
import re

CORPUS = {
    "retry": ["我还是没有找到", "没找到", "没看见", "还没拿到", "不是这个", "不是这杯", "找错了", "在哪儿", "在哪里", "它在哪里", "你找到了吗", "找到了吗", "再帮我找找"],
    "complete": ["找到了", "我找到了", "我已经找到了", "已经找到了", "找到了谢谢", "拿到了", "我拿到了", "就是这个", "就是这杯", "这就是我的咖啡"],
    "verify": ["这是咖啡吗", "这杯是不是咖啡", "这个对吗", "是这个吗", "确认一下", "这就是咖啡", "就是咖啡", "它是冰咖啡", "我说的是冰咖啡"],
}
REPLIES = {
    "retry": "好，我继续帮你找{goal}。",
    "complete": "好，你已经找到{goal}了，这次寻找结束。",
    "located": "我看到{goal}了。{position}你找到了吗？",
    "candidate": "看到{candidate}，还不能确认是{goal}。可以把杯身标签朝向镜头，我帮你核对。",
    "searching": "还没看到{goal}。{scene}",
}


def search_control(text, previous=None):
    if not previous or not previous.main_task or previous.intent not in {"find_product", "find_entrance", "find_cashier"}:
        return ""
    value = re.sub(r"[\s，。！？!?～~]", "", str(text or ""))
    for control, examples in CORPUS.items():
        if value in examples:
            return control
    # Negation wins over a contained completion phrase; never swallow a new goal.
    if re.fullmatch(r"(?:我|但是|可是|嗯|啊|还是|仍然|还|真的|依然)*(?:没|没有)(?:找|看|拿)到(?:它|这杯|咖啡)?(?:啊|呀|呢)?", value):
        return "retry"
    return ""


def search_stage(parsed, intent):
    from services.sensing import object_found
    if object_found(parsed, intent):
        return "located"
    if parsed.get("target_match") == "candidate":
        return "candidate"
    return "searching"


def stage_speech(parsed, goal, stage):
    goal = spoken_goal(goal)
    prefix = "注意，请先停下。" if parsed.get("risk_level") == "high" else ""
    if stage == "located":
        position = str(parsed.get("speech") or "")
        return prefix + REPLIES[stage].format(goal=goal, position=position)
    if stage == "candidate":
        candidate = str(parsed.get("candidate_description") or "一杯饮品")[:30]
        direction = str(parsed.get("direction") or "")
        if direction and direction != "未确定":
            candidate = direction + "的" + candidate
        return prefix + REPLIES[stage].format(goal=goal, candidate=candidate)
    scene = str(parsed.get("scene") or "")
    scene = f"眼前是{scene}。" if scene and not scene.startswith("未确定") else "我继续帮你看。"
    return prefix + REPLIES[stage].format(goal=goal, scene=scene)


def spoken_goal(goal):
    return re.sub(r"^我的", "你的", str(goal or "要找的东西"))

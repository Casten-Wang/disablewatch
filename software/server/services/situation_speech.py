"""碰到什么情况，就说这一句。

视障产品里常见的做法是：一种情况只留一句，先说现在怎样，再说下一步。
Seeing AI 的文档对准是「往左、拿稳、没有字」各一句。光语找物用状态机，
没看到就不报位置。下面这些句子按这个产品重写，不照搬别人的原文。

不说米和步数，不说可以过马路，也不说可以放下盲杖。
"""

from __future__ import annotations

LINES = {
    "no_camera": "没有摄像头。我看不到眼前。",
    "need_permission": "请允许使用摄像头。允许之后我才能看。",
    "no_picture": "没有画面。我不能说东西在哪。",
    "camera_stopped": "摄像头停了。点一下再打开。",
    "not_heard": "没听清，请再说一次。",
    "demo_cannot_hear": "这台是演示，听不到你刚说的话。",
    "demo_cannot_see": "这台是演示，我没有真的看这张图，不能说东西在哪。",
    "not_a_thing": "这句不是在找东西。要找什么，直接说名字。",
    "still_looking": "还没看到。我继续看。",
    "ask_again": "这一下没看清。请再对一下。",
    "model_failed": "现在看不了。等一下再试。",
    "too_dark": "画面太暗，我看不清。换个亮一点的地方。",
    "blank_frame": "画面是空的。我不能说东西在哪。",
    "busy": "上一眼还在看。等一下。",
    "way_unclear": "我还没看清往哪边让。先停一下，用盲杖探一下。",
    "cancel": "好，这个不找了。",
}


def say(key: str) -> str:
    return LINES.get(str(key or "").strip()) or LINES["ask_again"]


def all_lines() -> dict:
    return dict(LINES)

"""公开网页检索。不依赖小米的搜索插件，也不需要单独的密钥。"""

from __future__ import annotations

import re
import urllib.parse
import urllib.request
from typing import List

_SNIPPET_RE = re.compile(
    r'class="result__snippet"[^>]*>(.*?)</a>',
    re.IGNORECASE | re.DOTALL,
)
_TAG_RE = re.compile(r"<[^>]+>")
_SPACE_RE = re.compile(r"\s+")


def search_snippets(query: str, limit: int = 3) -> List[str]:
    text = str(query or "").strip()
    if not text:
        return []
    url = "https://html.duckduckgo.com/html/?" + urllib.parse.urlencode({"q": text[:80]})
    request = urllib.request.Request(url, headers={"User-Agent": "see-next-step"})
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            html = response.read().decode("utf-8", "replace")
    except Exception:
        return []
    return snippets_from_html(html, limit)


def snippets_from_html(html: str, limit: int = 3) -> List[str]:
    found: List[str] = []
    for raw in _SNIPPET_RE.findall(str(html or "")):
        line = _TAG_RE.sub("", raw)
        line = _SPACE_RE.sub(" ", line).strip()
        if len(line) < 8 or line in found:
            continue
        found.append(line[:80])
        if len(found) >= max(1, int(limit)):
            break
    return found

import unittest

from minicpmo_runner import apply_distance_band, humanize_search_speech
from services.situation_speech import LINES, say


class SituationSpeechTests(unittest.TestCase):
    def test_each_situation_has_one_sentence(self):
        banned = ("米", "步", "过马路", "可以不拿")
        self.assertIn("demo_cannot_see", LINES)
        self.assertIn("no_picture", LINES)
        for key, line in LINES.items():
            self.assertTrue(line.endswith("。"), key)
            self.assertLessEqual(line.count("。"), 2, key)
            for word in banned:
                self.assertNotIn(word, line, key)
        self.assertEqual(say("missing"), LINES["ask_again"])

    def test_unseen_demo_does_not_invent_a_place(self):
        spoken = humanize_search_speech(
            {
                "intent": "find_product",
                "target": "可乐",
                "direction": "正前方",
                "anchor": "货架",
                "level": "手高这一层",
                "slot": "中间",
                "situation": "demo_cannot_see",
                "confidence": "medium",
            },
            intent="find_product",
            target="可乐",
            main_task="帮我找可乐",
        )
        self.assertIn("没有真的看", spoken["speech"])
        self.assertNotIn("货架", spoken["speech"])
        self.assertEqual(spoken["direction"], "未确定")
        self.assertIs(spoken["target_visible"], False)

    def test_a_real_distance_band_is_still_spoken_on_a_real_sentence(self):
        updated = apply_distance_band({"speech": "可乐在你正前方。", "direction": "正前方"}, "一臂")
        self.assertIn("一臂远", updated["speech"])
        self.assertNotIn("米", updated["speech"])

"""Candidate chain, accept, stale-base and outside-edit rejection, edit log (spec 5-5 to 5-7)."""
import sys

sys.dont_write_bytecode = True

import json  # noqa: E402
import unittest  # noqa: E402

from test_core_kit import CLEAN, CoreCase, checks, md5, run_fixture_lua, sha  # noqa: E402

REVIEW = {"by": "ai", "verdict": "not_worse", "note": "neck off (0,1), within slack"}


class Chain(CoreCase):
    def test_candidates_are_isolated_and_chained(self):
        orig = md5(self.r.file)
        base = sha(self.r.file)
        a = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        b = self.r.edit("variant_swap", part="eye", frames=["walk:2"], variant="closed")
        self.assertEqual((a["parent"], b["parent"]), ("original", a["candidate"]))
        self.assertEqual(md5(self.r.file), orig)
        st = self.r.ok("cand_status")
        self.assertEqual((st["root_sha256"], st["head"]), (base, b["candidate"]))
        self.assertEqual([(i["id"], i["tool"]) for i in st["items"]],
                         [(a["candidate"], "part_move"), (b["candidate"], "variant_swap")])
        cdir = self.r.dir / "cand" / b["candidate"]
        for name in ("tiny.aseprite", "tiny.colors.json", "rig.json", "meta.json", "compare.png", "frames/walk-2.png"):
            self.assertTrue((cdir / name).is_file(), name)
        meta = json.loads((cdir / "meta.json").read_text())
        self.assertEqual((meta["id"], meta["parent"], meta["tool"], meta["sha256"]),
                         (b["candidate"], a["candidate"], "variant_swap", b["sha256"]))
        # the head candidate keeps both edits; the original keeps neither
        head = self.r.rig("head")
        self.assertEqual(head["frames"][2]["parts"][1]["pos"], [6, 8])
        self.assertEqual(head["frames"][3]["parts"][2]["variant"], "closed")
        orig_rig = self.r.rig()
        self.assertEqual(orig_rig["frames"][2]["parts"][1]["pos"], [6, 7])
        self.assertEqual(self.r.rig(a["candidate"])["frames"][3]["parts"][2]["variant"], "open")

    def test_stale_base_is_rejected(self):
        base = sha(self.r.file)
        self.r.ok("part_move", base_sha256=base, part="head", frames=["walk:1"], dx=0, dy=1)
        e = self.assertError(self.r.call("part_move", base_sha256=base, part="head", frames=["walk:2"], dx=0, dy=1),
                             "E_STALE")
        last = self.r.log()[-1]
        self.assertEqual(e["details"]["current_sha256"], self.r.head_sha())
        self.assertEqual(len(self.cand_dirs()), 1)
        self.assertEqual((last["event"], last["tool"], last["ok"], last["error"], last["candidate"]),
                         ("call", "part_move", False, {"code": "E_STALE"}, None))

    def test_accept(self):
        base = sha(self.r.file)
        a = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        b = self.r.edit("frame_duration", frames=["walk:*"], ms=150)
        with checks():
            e = self.assertError(self.r.call("accept", candidate=a["candidate"], base_sha256=base, request="x",
                                             review=REVIEW), "E_NOT_HEAD")
            self.assertEqual(e["details"]["head"], b["candidate"])
            self.assertError(self.r.call("accept", candidate=b["candidate"], base_sha256=b["sha256"], request="x",
                                         review=REVIEW), "E_STALE")
        fail = {"fail": 1, "warn": 0, "findings": [{"check": "R3", "level": "FAIL", "frame": "walk:1", "part": "head",
                                                    "variant": "side", "at": None, "msg": "x", "data": {}}]}
        with checks(fail):
            e = self.assertError(self.r.call("accept", candidate=b["candidate"], base_sha256=base, request="x",
                                             review=REVIEW), "E_CHECK_FAIL")
            self.assertEqual(e["details"]["findings"][0]["check"], "R3")
        self.assertError(self.r.call("accept", candidate=b["candidate"], base_sha256=base, request="x", review=REVIEW),
                         "E_CHECKS_UNAVAILABLE")
        self.assertEqual(sha(self.r.file), base, "refused accepts leave the original alone")
        n_accepts = sum(1 for x in self.r.log() if x["event"] == "accept")
        with checks(CLEAN):
            res = self.r.ok("accept", candidate=b["candidate"], base_sha256=base, request="걷기 1프레임 머리 1px 내려",
                            review=REVIEW)
        self.assertEqual(res["sha256"], b["sha256"])
        self.assertEqual(sha(self.r.file), b["sha256"])
        self.assertEqual(res["log"], "tiny/edits/log.jsonl")
        self.assertEqual(self.cand_dirs(), [])
        chain = json.loads((self.r.dir / "cand" / "chain.json").read_text())
        self.assertEqual((chain["head"], chain["items"], chain["root_sha256"]), (None, [], None))
        self.assertGreater(chain["next"], int(b["candidate"][1:]))
        review = self.r.dir / "edits" / "review" / str(n_accepts + 1)
        self.assertEqual(res["review_dir"], f"tiny/edits/review/{n_accepts + 1}")
        self.assertTrue((review / f"{a['candidate']}.png").is_file())
        rig = self.r.rig()
        self.assertEqual(rig["source"]["sha256"], b["sha256"])
        self.assertEqual([f["ms"] for f in rig["frames"]][2:], [150, 150])
        self.assertEqual(rig["frames"][2]["parts"][1]["pos"], [6, 8])
        log = self.r.log()
        acc = [x for x in log if x["event"] == "accept"][-1]
        self.assertEqual((acc["candidate"], acc["chain"], acc["before_sha256"], acc["after_sha256"]),
                         (b["candidate"], [a["candidate"], b["candidate"]], base, b["sha256"]))
        self.assertEqual((acc["review"], acc["criteria_change"], acc["request"]), (REVIEW, False, "걷기 1프레임 머리 1px 내려"))
        self.assertEqual(res["line"], len(log) - 1)  # the rig_read above logged one more call
        call = next(x for x in log if x.get("candidate") == a["candidate"])
        self.assertEqual((call["tool"], call["parent"], call["base_sha256"], call["changed"]["frames"]),
                         ("part_move", "original", base, ["walk:1"]))
        nxt = self.r.edit("frame_duration", frames=["idle:1"], ms=300)
        self.assertEqual(nxt["parent"], "original")
        self.assertGreater(int(nxt["candidate"][1:]), int(b["candidate"][1:]), "candidate ids are not reused")

    def test_criteria_change_is_logged(self):
        base = sha(self.r.file)
        e = self.r.edit("meta_set", scope="part", part="head", set={"slack": 2})
        self.assertTrue(e["criteria_change"])
        with checks():
            self.r.ok("accept", candidate=e["candidate"], base_sha256=base, request="slack",
                      review={"by": "user", "verdict": "not_worse", "note": "asked"})
        acc = [x for x in self.r.log() if x["event"] == "accept"][-1]
        self.assertTrue(acc["criteria_change"])

    def test_cand_reset(self):
        a = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        b = self.r.edit("part_move", part="head", frames=["walk:2"], dx=0, dy=1)
        c = self.r.edit("part_move", part="head", frames=["idle:1"], dx=0, dy=1)
        res = self.r.ok("cand_reset", to=a["candidate"])
        self.assertEqual((res["dropped"], res["head"]), ([b["candidate"], c["candidate"]], a["candidate"]))
        self.assertEqual(self.cand_dirs(), [a["candidate"]])
        d = self.r.edit("part_move", part="head", frames=["walk:2"], dx=0, dy=1)
        self.assertEqual(d["parent"], a["candidate"])
        self.assertNotIn(d["candidate"], (b["candidate"], c["candidate"]))
        self.assertError(self.r.call("cand_reset", to=c["candidate"]), "E_NOT_FOUND")
        self.r.ok("cand_reset")
        self.assertEqual(self.cand_dirs(), [])
        self.assertEqual(self.r.log()[-1]["event"], "reset")


class Outside(CoreCase):
    def test_original_changed_during_chain(self):
        a = self.r.edit("part_move", part="head", frames=["walk:1"], dx=0, dy=1)
        run_fixture_lua("gui_edit.lua", self.r.file)   # someone saves the original in Aseprite
        e = self.assertError(self.r.call("part_move", base_sha256=a["sha256"], part="head", frames=["walk:2"], dx=0, dy=1),
                             "E_ORIGINAL_CHANGED")
        self.assertEqual(e["details"]["current_sha256"], sha(self.r.file))
        with checks():
            self.assertError(self.r.call("accept", candidate=a["candidate"], base_sha256=sha(self.r.file), request="x",
                                         review=REVIEW), "E_ORIGINAL_CHANGED")
        self.assertEqual(self.cand_dirs(), [a["candidate"]])
        self.r.ok("cand_reset")
        self.r.ok("part_move", base_sha256=sha(self.r.file), part="head", frames=["walk:2"], dx=0, dy=1)

    def test_rig_read_logs_external_once_and_unnamed_tile(self):
        run_fixture_lua("gui_edit.lua", self.r.file)
        self.r.ok("rig_read")
        self.r.ok("rig_read")
        ext = [x for x in self.r.log() if x["event"] == "external"]
        self.assertEqual(len(ext), 1)
        self.assertEqual(ext[0]["sha256"], sha(self.r.file))
        rig = self.r.rig()
        eye = rig["parts"]["eye"]
        self.assertEqual(eye["unnamed_tiles"], [3])
        f1 = rig["frames"][0]["parts"][2]
        self.assertEqual((f1["variant"], f1["tile"]), (None, 3))
        rows = self.r.ok("variant_rows", part="eye", variant="#3")
        self.assertEqual((rows["variant"], rows["rows"], rows["used_in"]), (None, ["1", "."], ["idle:1"]))
        e = self.r.edit("variant_rename", part="eye", variant="#3", to="squint")
        self.assertEqual(e["tile"], 3)
        rig = self.r.rig("head")
        self.assertEqual(rig["parts"]["eye"]["unnamed_tiles"], [])
        self.assertEqual(rig["parts"]["eye"]["variants"]["squint"]["used_in"], ["idle:1"])


if __name__ == "__main__":
    unittest.main()

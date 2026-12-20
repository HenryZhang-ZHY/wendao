from __future__ import annotations

import importlib.util
import json
import threading
import sys
import tempfile
from types import SimpleNamespace
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import numpy as np

ENGINE = Path(__file__).resolve().parents[1] / "resources" / "engine"
sys.path.insert(0, str(ENGINE))
spec = importlib.util.spec_from_file_location("qwen_worker", ENGINE / "worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class ChunkPlanningTests(unittest.TestCase):
    def test_short_audio_is_one_chunk(self):
        samples = np.zeros(500, dtype=np.int16)
        self.assertEqual(worker.plan_chunks(samples, 100, 10.0, 2.0, 2.0), [(0, 500)])

    def test_empty_audio_has_no_chunks(self):
        self.assertEqual(worker.plan_chunks(np.zeros(0, dtype=np.int16), 16000), [])

    def test_long_audio_is_split_at_quiet_pauses_without_gaps(self):
        sr = 1000
        samples = np.full(25 * sr, 1800, dtype=np.int16)
        # Two deliberately quiet pauses, both just off the preferred cut times.
        samples[10_800 - 200 : 10_800 + 200] = 0
        samples[20_400 - 180 : 20_400 + 180] = 0

        ranges = worker.plan_chunks(samples, sr, 10.0, 2.0, 2.0)
        self.assertEqual(ranges[0][0], 0)
        self.assertEqual(ranges[-1][1], len(samples))
        for (_, end), (start, _) in zip(ranges, ranges[1:]):
            self.assertEqual(end, start, "chunks must cover every sample exactly once")
        self.assertEqual(len(ranges), 3)
        self.assertGreaterEqual(ranges[0][1], 10_600)
        self.assertLessEqual(ranges[0][1], 11_000)
        self.assertGreaterEqual(ranges[1][1], 20_200)
        self.assertLessEqual(ranges[1][1], 20_600)
        for start, end in ranges:
            self.assertGreaterEqual(end - start, 2 * sr)
            self.assertLessEqual(end - start, 12 * sr)


class OutputTests(unittest.TestCase):
    def test_formats_only_plain_transcript_paragraphs(self):
        self.assertEqual(
            worker.format_transcript([" 第一段。 ", "", "第二段！\n", "  第三段。"]),
            "第一段。\n\n第二段！\n\n第三段。\n",
        )

    def test_writes_utf8_without_overwriting_an_existing_transcript(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "会议_转写.md"
            worker.write_transcript(output, ["这是第一段。", "这是第二段。"])
            self.assertEqual(output.read_text(encoding="utf-8"), "这是第一段。\n\n这是第二段。\n")
            with self.assertRaises(worker.WorkerError) as caught:
                worker.write_transcript(output, ["不要覆盖旧稿。"])
            self.assertEqual(caught.exception.code, "OUTPUT_EXISTS")
            self.assertEqual(output.read_text(encoding="utf-8"), "这是第一段。\n\n这是第二段。\n")

    def test_refuses_empty_transcript(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "empty.md"
            with self.assertRaises(worker.WorkerError) as caught:
                worker.write_transcript(output, ["  ", ""])
            self.assertEqual(caught.exception.code, "EMPTY_RESULT")
            self.assertFalse(output.exists())

    def test_permission_error_fails_once_instead_of_retrying_temp_names(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "meeting_转写.md"
            denied = PermissionError(13, "Permission denied")
            with patch("builtins.open", side_effect=denied) as opened:
                with self.assertRaises(worker.WorkerError) as caught:
                    worker.write_transcript(output, ["文字"])
            self.assertEqual(caught.exception.code, "OUTPUT_WRITE_FAILED")
            self.assertEqual(opened.call_count, 1)
            self.assertFalse(output.exists())

    def test_falls_back_to_app_outputs_when_source_folder_is_not_writable(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            blocked_parent = root / "not-a-directory"
            blocked_parent.write_text("x", encoding="utf-8")
            requested = blocked_parent / "会议_转写.md"
            fallback = root / "app-outputs"

            saved, content = worker.save_transcript(requested, ["第一段。", "第二段。"], fallback)
            self.assertEqual(saved, (fallback / "会议_转写.md").resolve())
            self.assertEqual(content, "第一段。\n\n第二段。\n")
            self.assertEqual(saved.read_text(encoding="utf-8"), content)
            self.assertFalse(requested.exists())

            second, _ = worker.save_transcript(requested, ["另一份。"], fallback)
            self.assertEqual(second.name, "会议_转写 (2).md")
            self.assertEqual(saved.read_text(encoding="utf-8"), content, "existing transcript must stay untouched")

    def test_fallback_never_hides_a_real_output_collision(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            existing = root / "会议_转写.md"
            existing.write_text("旧稿", encoding="utf-8")
            fallback = root / "fallback"
            with self.assertRaises(worker.WorkerError) as caught:
                worker.save_transcript(existing, ["新稿"], fallback)
            self.assertEqual(caught.exception.code, "OUTPUT_EXISTS")
            self.assertEqual(existing.read_text(encoding="utf-8"), "旧稿")
            self.assertFalse(fallback.exists())


class StreamingTests(unittest.TestCase):
    def test_each_finished_paragraph_is_emitted_before_its_progress(self):
        outputs = ["第一段。", "   ", "第二段！", "第三段。"]

        class Session:
            def __init__(self):
                self.calls = []

            def run(self, pcm, **kwargs):
                self.calls.append(kwargs)
                return SimpleNamespace(text=outputs[len(self.calls) - 1], language="zh")

        session = Session()
        events = []
        texts, languages = worker.transcribe_ranges(
            session,
            np.zeros(64000, dtype=np.int16),
            [(0, 16000), (16000, 32000), (32000, 48000), (48000, 64000)],
            on_event=lambda kind, **fields: events.append({"kind": kind, **fields}),
        )
        self.assertEqual(texts, ["第一段。", "第二段！", "第三段。"])
        self.assertEqual(languages, ["zh", "zh", "zh", "zh"])
        partials = [event for event in events if event["kind"] == "partial"]
        self.assertEqual([event["text"] for event in partials], texts)
        self.assertEqual([event["completed"] for event in partials], [1, 3, 4])
        self.assertEqual(len([event for event in events if event["kind"] == "progress"]), 4)
        for paragraph in partials:
            partial_at = next(i for i, event in enumerate(events) if event is paragraph)
            progress_at = next(
                i
                for i, event in enumerate(events)
                if event["kind"] == "progress" and event["completed"] == paragraph["completed"]
            )
            self.assertLess(partial_at, progress_at)
        self.assertTrue(all(call == {} for call in session.calls))

    def test_applied_hints_are_passed_to_every_chunk(self):
        calls = []

        class Session:
            def run(self, pcm, **kwargs):
                calls.append(kwargs)
                return SimpleNamespace(text="一段。", language="zh")

        hints = {"status": "applied", "vocabulary": ["拼多多", "黄峥"], "prompt": "商业管理背景。"}
        worker.transcribe_ranges(
            Session(),
            np.zeros(32000, dtype=np.int16),
            [(0, 16000), (16000, 32000)],
            enrichment=hints,
            on_event=lambda kind, **fields: None,
        )
        self.assertEqual(
            calls,
            [
                {"vocabulary": ["拼多多", "黄峥"], "prompt": "商业管理背景。"},
                {"vocabulary": ["拼多多", "黄峥"], "prompt": "商业管理背景。"},
            ],
        )


class BackendSelectionTests(unittest.TestCase):
    def test_auto_prefers_the_fast_backends_and_falls_back_cleanly(self):
        self.assertEqual(worker.choose_backend_kind(["vulkan", "cpu"], "auto"), "vulkan")
        self.assertEqual(worker.choose_backend_kind(["cpu", "vulkan", "cuda"], "auto"), "cuda")
        self.assertEqual(worker.choose_backend_kind(["cpu"], "auto"), "cpu")
        self.assertEqual(worker.choose_backend_kind(["vulkan", "cpu"], "cpu"), "cpu")

    def test_explicit_backend_must_be_available(self):
        with self.assertRaises(worker.WorkerError) as caught:
            worker.choose_backend_kind(["vulkan", "cpu"], "cuda")
        self.assertEqual(caught.exception.code, "BACKEND_UNAVAILABLE")


class XiaoyuzhouTests(unittest.TestCase):
    def setUp(self):
        self.fixture = (Path(__file__).parent / "fixtures" / "xiaoyuzhou_episode.html").read_text(encoding="utf-8")

    def test_extracts_canonical_episode_link_from_shared_text(self):
        shared = "听这期：https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c?utm_source=wechat ，聊聊拼多多"
        self.assertEqual(
            worker.extract_xiaoyuzhou_url(shared),
            "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
        )
        with self.assertRaises(worker.WorkerError) as caught:
            worker.extract_xiaoyuzhou_url("https://www.xiaoyuzhoufm.com/podcast/abc")
        self.assertEqual(caught.exception.code, "URL_INVALID")
        with self.assertRaises(worker.WorkerError):
            worker.extract_xiaoyuzhou_url("https://example.com/episode/660803a01519139e4f8be08c")

    def test_parses_real_podcast_episode_json_ld(self):
        info = worker.parse_xiaoyuzhou_html(self.fixture)
        self.assertEqual(info["title"], "在拼多多工作：身体在地狱，灵魂在天堂")
        self.assertEqual(info["podcast"], "小马宋商业观察")
        self.assertEqual(info["audioUrl"], "https://media.xyzcdn.net/lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a")
        self.assertEqual(info["sourceUrl"], "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c")
        self.assertIn("于冬琪", info["description"])
        self.assertIn("00:01:58 拼多多是一家什么样的公司？", info["description"])
        self.assertEqual(info["datePublished"], "2024-03-30T12:20:47.363Z")
        self.assertEqual(info["timeRequired"], "PT96M")

    def test_rejects_html_without_episode_metadata_or_audio(self):
        with self.assertRaises(worker.WorkerError) as caught:
            worker.parse_xiaoyuzhou_html("<html><body>not a podcast page</body></html>")
        self.assertEqual(caught.exception.code, "META_NOT_FOUND")
        bad = self.fixture.replace(
            '"contentUrl":"https://media.xyzcdn.net/lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a"',
            '"contentUrl":""',
        )
        with self.assertRaises(worker.WorkerError) as caught:
            worker.parse_xiaoyuzhou_html(bad)
        self.assertEqual(caught.exception.code, "META_INVALID")


class HistoryTests(unittest.TestCase):
    def test_saves_a_self_contained_history_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            fields = {
                "title": "在拼多多工作：身体在地狱，灵魂在天堂",
                "sourceType": "url",
                "source": "https://www.xiaoyuzhoufm.com/episode/660803a01519139e4f8be08c",
                "sourceName": "lhKiDMQHaitBwQASSOq1mRWNUDNr.m4a",
                "outputPath": str(Path(tmp) / "episode_转写.md"),
                "text": "转写全文。",
                "durationSec": 5760.0,
                "elapsedSec": 200.0,
                "characters": 5,
                "chunks": 59,
                "backend": "cuda",
                "language": "zh",
                "episode": {"podcast": "小马宋商业观察", "audioUrl": "https://media.xyzcdn.net/a.m4a"},
            }
            history_id = worker.save_history_entry(Path(tmp), fields)
            saved = json.loads((Path(tmp) / f"{history_id}.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["id"], history_id)
            self.assertEqual(saved["schemaVersion"], 1)
            self.assertGreater(saved["createdAt"], 0)
            self.assertEqual(saved["title"], fields["title"])
            self.assertEqual(saved["text"], "转写全文。")
            self.assertEqual(saved["episode"]["podcast"], "小马宋商业观察")

    def test_history_ids_do_not_overwrite_existing_records(self):
        with tempfile.TemporaryDirectory() as tmp:
            ids = {worker.save_history_entry(Path(tmp), {"title": str(i), "text": "x"}) for i in range(5)}
            self.assertEqual(len(ids), 5)

    def test_makes_windows_safe_unicode_filename(self):
        stem = worker.make_safe_stem(' 在拼多多: A/B*? "采访" <一>|二|. ')
        self.assertTrue(stem)
        self.assertNotIn("/", stem)
        self.assertNotIn("\\", stem)
        self.assertNotIn("*", stem)
        self.assertNotIn("?", stem)
        self.assertNotIn('"', stem)
        self.assertNotIn("<", stem)
        self.assertNotIn(">", stem)
        self.assertNotIn("|", stem)
        self.assertLessEqual(len(stem), 80)
        self.assertFalse(stem.endswith((" ", ".")))


class DownloadTests(unittest.TestCase):
    def test_downloads_audio_in_chunks_and_reports_progress(self):
        payload = bytes(range(256)) * 3000

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "audio/mp4")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as tmp:
                destination = Path(tmp) / "audio.m4a"
                seen = []
                worker.download_audio(
                    f"http://127.0.0.1:{server.server_port}/audio.m4a",
                    destination,
                    progress=lambda received, total: seen.append((received, total)),
                )
                self.assertEqual(destination.read_bytes(), payload)
                self.assertTrue(seen)
                self.assertEqual(seen[-1], (len(payload), len(payload)))
        finally:
            server.shutdown()
            server.server_close()


class CleanupTests(unittest.TestCase):
    def test_removes_only_worker_owned_stale_work_folders(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stale = root / "qwen3-asr-oldrun"
            (stale / "nested").mkdir(parents=True)
            (stale / "nested" / "audio.wav").write_bytes(b"partial")
            keep = root / "outputs"
            keep.mkdir()
            with patch.object(worker, "ENGINE_DIR", root):
                worker.cleanup_stale_workdirs()
            self.assertFalse(stale.exists())
            self.assertTrue(keep.exists())


class DeepSeekTests(unittest.TestCase):
    def test_settings_encrypt_the_api_key_at_rest_and_can_be_cleared(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "settings.json"
            secret = "sk-test-byok-12345678"
            saved = worker.save_deepseek_settings(
                path, {"apiKey": secret, "model": "deepseek-flash", "enabled": True}
            )
            self.assertTrue(saved["configured"])
            self.assertTrue(saved["enabled"])
            self.assertEqual(saved["model"], "deepseek-flash")
            self.assertNotIn(secret, path.read_text(encoding="utf-8"))
            self.assertNotIn("apiKey", saved)
            loaded = worker.load_deepseek_settings(path)
            self.assertEqual(loaded["apiKey"], secret)
            worker.clear_deepseek_settings(path)
            self.assertFalse(path.exists())
            self.assertFalse(worker.load_deepseek_settings(path)["configured"])

    def test_saving_without_a_new_key_keeps_the_previous_secret(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "settings.json"
            worker.save_deepseek_settings(path, {"apiKey": "sk-keep-me-1111", "enabled": True})
            saved = worker.save_deepseek_settings(path, {"apiKey": "", "model": "deepseek-v4-pro", "enabled": False})
            loaded = worker.load_deepseek_settings(path)
            self.assertEqual(loaded["apiKey"], "sk-keep-me-1111")
            self.assertEqual(saved["model"], "deepseek-v4-pro")
            self.assertFalse(saved["enabled"])

    def test_generates_clean_vocabulary_and_prompt_through_chat_completions(self):
        seen = {}
        content = json.dumps(
            {
                "vocabulary": [" 于冬琪 ", "拼多多", "于冬琪", "", "x" * 90],
                "prompt": "  本期讨论拼多多与商业管理。\n背景仅供参考。 ",
            },
            ensure_ascii=False,
        )

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                seen["path"] = self.path
                seen["authorization"] = self.headers.get("Authorization")
                length = int(self.headers.get("Content-Length", "0"))
                seen["body"] = json.loads(self.rfile.read(length).decode("utf-8"))
                response = json.dumps(
                    {
                        "choices": [
                            {"finish_reason": "stop", "message": {"role": "assistant", "content": content}}
                        ]
                    }
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(response)))
                self.end_headers()
                self.wfile.write(response)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            episode = worker.parse_xiaoyuzhou_html(
                (Path(__file__).parent / "fixtures" / "xiaoyuzhou_episode.html").read_text(encoding="utf-8")
            )
            hints = worker.generate_transcription_hints(
                episode,
                "sk-test-secret",
                model="deepseek-flash",
                api_base=f"http://127.0.0.1:{server.server_port}",
            )
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual(seen["path"], "/chat/completions")
        self.assertEqual(seen["authorization"], "Bearer sk-test-secret")
        self.assertEqual(seen["body"]["model"], "deepseek-flash")
        self.assertEqual(seen["body"]["response_format"], {"type": "json_object"})
        self.assertEqual(seen["body"]["thinking"], {"type": "disabled"})
        self.assertIn("在拼多多工作", seen["body"]["messages"][1]["content"])
        self.assertIn("于冬琪", seen["body"]["messages"][1]["content"])
        self.assertEqual(hints["vocabulary"], ["于冬琪", "拼多多"])
        self.assertEqual(hints["prompt"], "本期讨论拼多多与商业管理。 背景仅供参考。")
        self.assertEqual(hints["model"], "deepseek-flash")

    def test_missing_or_disabled_byok_skips_deepseek_without_a_request(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "settings.json"
            episode = {"title": "t", "podcast": "p", "description": "d"}
            self.assertIsNone(worker.prepare_transcription_hints(episode, settings_path=path))
            worker.save_deepseek_settings(path, {"apiKey": "sk-never-sent", "enabled": False})
            self.assertIsNone(worker.prepare_transcription_hints(episode, settings_path=path))


if __name__ == "__main__":
    unittest.main()

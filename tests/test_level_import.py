import base64
import gzip
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import level_import as source


class LevelTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cache = Path(tmp.name)
        self.path = self.cache / "42.json"
        self.record = {"id": 42, "encodedLevel": base64.urlsafe_b64encode(
            gzip.compress(b"kA2,0;1,8,2,120,3,15;")).decode()}
        cache = patch.object(source, "CACHE", self.cache)
        cache.start()
        self.addCleanup(cache.stop)

    def test_official_and_cache(self):
        body = "1:42:2:Test:4:" + self.record["encodedLevel"] + ":18:4#extra"
        with patch.object(source, "request_text", return_value=body) as call:
            self.assertEqual(source.get_level(42)["stars"], 4)
            self.assertTrue(source.get_level(42)["cached"])
            self.assertEqual(call.call_count, 1)

    def test_bad_cache_wrong_id_fallback(self):
        self.path.write_text("{")
        with patch.object(source, "fetch_official_level", return_value={**self.record, "id": 43}), \
                patch.object(source, "fetch_dataset_level", return_value=self.record):
            self.assertEqual(source.get_level(42), self.record)
            self.assertEqual(json.loads(self.path.read_text()), self.record)

    def test_stale_cache_and_no_poisoning(self):
        self.path.write_text(json.dumps(self.record))
        os.utime(self.path, (0, 0))
        with patch.object(source, "request_text", return_value="1:42:4:H4sIAAAA"):
            self.assertTrue(source.get_level(42)["stale"])
            self.path.unlink()
            with self.assertRaises(source.LevelImportError):
                source.get_level(42)
            self.assertFalse(self.path.exists())

    def test_invalid_id(self):
        for value in [0, -1, 1000000000]:
            with self.assertRaises(source.LevelImportError):
                source.get_level(value)

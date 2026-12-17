import ctypes
import unittest

from steamworks_ugc import PublishedFileResult, action_succeeded


class SteamResultTests(unittest.TestCase):
    def check_result(self, action="unsubscribe", result=1, file_id=456, failed=False, received=True):
        def get_result(utils, handle, payload, size, callback, failure):
            self.assertEqual(callback, 1315 if action == "unsubscribe" else 1313)
            self.assertEqual(size, 16)
            response = ctypes.cast(payload, ctypes.POINTER(PublishedFileResult)).contents
            response.result = result
            response.file_id = file_id
            ctypes.cast(failure, ctypes.POINTER(ctypes.c_bool)).contents.value = failed
            return received

        return action_succeeded(get_result, None, 123, action, "456")

    def test_confirmed_actions(self):
        for action in ("subscribe", "unsubscribe"):
            self.assertTrue(self.check_result(action))

    def test_rejects_failed_or_unrelated_result(self):
        for params in ({"result": 2}, {"file_id": 789}, {"failed": True}, {"received": False}):
            with self.subTest(**params):
                self.assertFalse(self.check_result(**params))


if __name__ == "__main__":
    unittest.main()

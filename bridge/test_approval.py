"""Offline checks for one-shot approval through private desktop IPC."""
import asyncio
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from desktop_host import Desktop
from server import BridgeSession, guarded_executor


class ApprovalTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.closed = asyncio.Event()
        self.ws = SimpleNamespace(peer="192.0.2.1", close_code=None,
                                  remote_address=("192.0.2.1", 123), wait_closed=self.closed.wait)
        self.ui = Desktop("127.0.0.1", default_policy="strict")
        self.publish = self.enterContext(patch("desktop_host.publish"))
        self.execute = AsyncMock(return_value={"stdout": "ok"})
        self.run = guarded_executor(self.ws, self.ui, self.execute)

    def decide(self, key, value):
        self.ui.command(dict(type="approval_decision", id=key, allow=value))

    async def request(self, args):
        task = asyncio.create_task(self.run("run_codex_task", args, Path.cwd()))
        await asyncio.sleep(0)
        return task, self.publish.call_args.kwargs["id"]

    async def test_two_requests_same_peer_approve_only_reviewed_snapshot(self):
        args = {"prompt": "first"}
        one, first = await self.request(args)
        args["prompt"] = "changed"
        two, second = await self.request({"prompt": "second"})
        self.assertNotEqual(first, second)
        self.execute.assert_not_called()
        self.decide(first, True)
        self.assertEqual("ok", (await one)["stdout"])
        self.decide(first, True)
        self.assertFalse(two.done())
        self.decide(second, "true")
        self.assertTrue((await two)["denied"])
        self.execute.assert_awaited_once()
        self.assertEqual({"prompt": "first"}, self.execute.await_args.args[1])
        self.assertFalse(self.ui.approvals)

    async def test_disconnect_overrides_simultaneous_allow(self):
        task, key = await self.request({"prompt": "test"})
        self.closed.set()
        self.decide(key, True)
        self.assertTrue((await task)["denied"])
        self.execute.assert_not_called()
        self.assertFalse(self.ui.approvals)

    async def test_timeout_and_cancellation_remove_pending_approvals(self):
        error = await self.ui.approve(self.ws, "open_on_pc", {}, Path.cwd(), timeout=0)
        self.assertIn("超时", error)
        self.assertFalse(self.ui.approvals)
        task, key = await self.request({"prompt": "test"})
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.decide(key, True)
        self.assertFalse(self.ui.approvals)
        self.execute.assert_not_called()

    async def test_all_pc_operations_require_approval_even_without_agent_runtime(self):
        self.ui.command({"type": "set_tool_policy", "allowWorkspaceReads": False})
        for name in ("open_on_pc", "read_workspace_file", "list_workspace_files",
                     "run_dev_command", "run_codex_task", "third_party"):
            task = asyncio.create_task(self.run(name, {}, Path.cwd()))
            await asyncio.sleep(0)
            self.decide(next(iter(self.ui.approvals)), False)
            self.assertTrue((await task)["denied"])
        self.execute.assert_not_called()
        await self.run("local_time", {}, Path.cwd())
        self.execute.assert_awaited_once()

    async def test_workspace_reads_auto_allowed_except_sensitive_and_mutating(self):
        ws_root = Path.cwd()
        self.ui = Desktop("127.0.0.1")
        self.run = guarded_executor(self.ws, self.ui, self.execute)
        self.assertEqual("workspace", self.ui.tool_policy)
        # Normal workspace inspection, Codex, and non-destructive commands auto-allow.
        self.assertEqual("ok", (await self.run("list_workspace_files", {"relative_dir": "."}, ws_root))["stdout"])
        self.assertEqual("ok", (await self.run("read_workspace_file", {"relative_path": "README.md"}, ws_root))["stdout"])
        self.assertEqual("ok", (await self.run("read_workspace_file", {"relative_path": "bridge/.env.example"}, ws_root))["stdout"])
        self.assertEqual("ok", (await self.run("run_codex_task", {"prompt": "summarize README"}, ws_root))["stdout"])
        self.assertEqual("ok", (await self.run("run_dev_command", {"command": "git status"}, ws_root))["stdout"])
        self.assertEqual(5, self.execute.await_count)
        self.assertFalse(self.ui.approvals)

        # Sensitive paths, escaping paths, open_on_pc, and extensions still require approval in workspace mode.
        for tool_name, bad_args, expect_sensitive in (
            ("read_workspace_file", {"relative_path": ".env"}, True),
            ("read_workspace_file", {"relative_path": "bridge/.env"}, True),
            ("read_workspace_file", {"relative_path": "local.properties"}, True),
            ("read_workspace_file", {"relative_path": "bridge/data/naiwa.sqlite3"}, True),
            ("read_workspace_file", {"relative_path": "cert.pem"}, True),
            ("read_workspace_file", {"relative_path": "../secret.txt"}, True),
            ("open_on_pc", {"target": "notepad"}, False),
            ("third_party", {}, False),
        ):
            task = asyncio.create_task(self.run(tool_name, bad_args, ws_root))
            await asyncio.sleep(0)
            self.assertTrue(self.ui.approvals, (tool_name, bad_args))
            self.assertEqual(expect_sensitive, self.publish.call_args.kwargs["sensitive"], (tool_name, bad_args))
            self.decide(next(iter(self.ui.approvals)), False)
            self.assertTrue((await task)["denied"], (tool_name, bad_args))

        # Full mode auto-allows all declared tools on paired Windows tray, while headless LAN stays denied.
        self.ui.command({"type": "set_tool_policy", "mode": "full"})
        self.assertEqual("full", self.ui.tool_policy)
        self.assertEqual("ok", (await self.run("open_on_pc", {"target": "notepad"}, ws_root))["stdout"])
        self.assertEqual("ok", (await self.run("third_party", {}, ws_root))["stdout"])
        self.assertFalse(self.ui.approvals)

        # Strict mode enforces approval and trustMode='workspace' switches back to workspace.
        self.ui.command({"type": "set_tool_policy", "mode": "strict"})
        task = asyncio.create_task(self.run("read_workspace_file", {"relative_path": "README.md"}, ws_root))
        await asyncio.sleep(0)
        req_id = next(iter(self.ui.approvals))
        self.assertFalse(self.publish.call_args.kwargs["sensitive"])
        self.assertTrue(self.publish.call_args.kwargs["canTrustWorkspace"])
        self.ui.command({"type": "approval_decision", "id": req_id, "allow": True, "trustMode": "workspace"})
        self.assertEqual("ok", (await task)["stdout"])
        self.assertEqual("workspace", self.ui.tool_policy)

        # Policy persists across Desktop restarts when policy_file is provided.
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            policy_path = Path(tmp) / "tool_policy.json"
            d1 = Desktop("127.0.0.1", policy_file=policy_path)
            d1.command({"type": "set_tool_policy", "mode": "full"})
            d2 = Desktop("127.0.0.1", policy_file=policy_path)
            self.assertEqual("full", d2.tool_policy)
            d2.command({"type": "set_tool_policy", "mode": "strict"})
            d3 = Desktop("127.0.0.1", policy_file=policy_path)
            self.assertEqual("strict", d3.tool_policy)

        # Headless LAN remains blocked even for normal workspace reads.
        headless = guarded_executor(self.ws, None, self.execute)
        self.assertTrue((await headless("list_workspace_files", {"relative_dir": "."}, ws_root))["denied"])
        self.assertTrue((await headless("read_workspace_file", {"relative_path": "README.md"}, ws_root))["denied"])

    async def test_live_denial_returns_error_without_launch(self):
        self.ws.send = AsyncMock()
        session = BridgeSession(self.ws, None, Path.cwd())
        session.execute = self.run
        session.session = live = AsyncMock()
        call = SimpleNamespace(id="test", name="open_on_pc", args={"target": "test"})
        with patch("server.log_event"):
            task = asyncio.create_task(session._handle_tool_call(call, live))
            await asyncio.sleep(0)
            self.decide(next(iter(self.ui.approvals)), False)
            await task
        response = live.send_tool_response.await_args.kwargs["function_responses"][0]
        self.assertTrue(response.response["denied"])
        self.execute.assert_not_called()

    async def test_no_unreviewable_or_headless_lan_execution(self):
        blocked = await self.run("run_dev_command", {"command": "x"*17000}, Path.cwd())
        self.assertTrue(blocked["denied"])
        headless = guarded_executor(self.ws, None, self.execute)
        self.assertTrue((await headless("open_on_pc", {}, Path.cwd()))["denied"])
        self.execute.assert_not_called()
        self.publish.assert_not_called()

    async def test_approval_transitions_same_task_from_awaiting_to_running(self):
        events = []

        async def on_progress(summary, status="running"):
            events.append((status, summary))

        task = asyncio.create_task(self.run("run_codex_task", {"prompt": "check"}, Path.cwd(), on_progress=on_progress))
        await asyncio.sleep(0)
        self.assertEqual("awaiting_approval", events[0][0])
        self.decide(next(iter(self.ui.approvals)), True)
        self.assertEqual("ok", (await task)["stdout"])
        self.assertEqual("running", events[1][0])

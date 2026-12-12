import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from unittest.mock import AsyncMock, patch

from services.sector_flow_realtime import CST, SectorFlowRealtimeService
from services.sector_watchlist import Group, Watchlist, WatchStore


class SectorWatchlistTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.service = SectorFlowRealtimeService()
        self.service.db_path = Path(directory.name) / "watch.sqlite3"
        self.service._open_database()
        self.addCleanup(self.service.connection.close)
        self.day = date(2026, 7, 27)
        self.catalog = [{"code": f"BK{i:04d}", "name": f"行业{i}", "market_cap": 60-i}
                        for i in range(1, 46)]
        self.service.watch.refresh(self.catalog, self.day)

    async def test_save_persist_and_collect_union_but_display_only_active(self):
        settings = Watchlist(active="科技", groups=[
            Group(name="科技", codes=["BK0041", "BK0001"]),
            Group(name="交叉", codes=["BK0001", "BK0002"]),
        ])
        with patch.object(self.service, "_schedule_minute_backfill"):
            await self.service.save_watchlist(settings)
        restored = WatchStore(self.service.connection)
        self.assertEqual(restored.settings.active, "科技")
        self.assertEqual(restored.settings.revision, 1)
        self.assertEqual([s["code"] for s in self.service._selection], ["BK0041", "BK0001", "BK0002"])
        self.assertEqual(self.service.history_data(self.day, None)["selection"],
                         self.service.snapshot_message()["data"]["selection"])
        detail = self.service.detail_history_data(self.day, 1, True)
        self.assertEqual([s["sector_code"] for s in detail["series"]], ["BK0041", "BK0001"])
        with self.assertRaises(ValueError):
            restored.save(Watchlist(revision=0))

    def test_exclusions_and_empty_group(self):
        settings = Watchlist(excluded=["BK0001"], groups=[Group(name="空", codes=[])])
        self.service.watch.save(settings)
        self.assertEqual(settings.selection(self.catalog)[-1]["code"], "BK0031")
        settings.active = "空"
        self.assertEqual(settings.selection(self.catalog, collect=True), [])
        for invalid in [["BK0001"], ["unknown"], ["BK0002", "BK0002"]]:
            settings.groups[0].codes = invalid
            with self.assertRaises(ValueError):
                settings.validate_catalog(self.catalog)

    async def test_new_sector_daily_cache_before_first_live_snapshot(self):
        self.service.watch.save(Watchlist(active="新", groups=[Group(name="新", codes=["BK0044"])]))
        now = datetime(2026, 7, 27, 16, tzinfo=CST)
        with patch("services.sector_flow_realtime.fetch_sector_daily_data", new=AsyncMock(
            return_value={"flows": [{"trade_date": "2026-07-27", "main_net": 200}]}
        )):
            daily = await self.service.daily_history_data(self.day, top=None, now=now, page=1)
        self.assertEqual(daily["total_items"], 1)
        self.assertEqual(daily["series"][0]["points"][0][1], 200)

    async def test_large_selection_batches_and_incremental_backfill(self):
        now = datetime(2026, 7, 27, 10, tzinfo=CST)
        self.service._activate(self.day, self.catalog[:31])
        with patch.object(self.service, "_fetch_batch", new=AsyncMock(return_value=[{}])) as fetch:
            await self.service._fetch_snapshot()
            self.assertEqual([len(call.args[0]) for call in fetch.await_args_list], [30, 1])
        with patch("services.sector_flow_realtime.fetch_sector_minute_data", new=AsyncMock(
            return_value={"flows": [{"time": "2026-07-27 09:30", "main_net": 20}]}
        )) as fetch:
            await self.service._run_minute_backfill(now)
            fetch.reset_mock()
            self.service._activate(self.day, self.catalog[:32])
            await self.service._run_minute_backfill(now)
            fetch.assert_awaited_once_with("BK0032", 240)
            self.service._activate(self.day, [])
            count = self.service.connection.execute("SELECT COUNT(*) FROM sector_flow_snapshot").fetchone()
            self.assertEqual(count, (32,))

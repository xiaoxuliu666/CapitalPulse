"""Saved industry groups, independent of the daily market-cap ranking."""

import json
import sqlite3
from datetime import date

from pydantic import BaseModel, Field


class Group(BaseModel):
    name: str = Field(min_length=1, max_length=24)
    codes: list[str] = Field(max_length=200)


class Watchlist(BaseModel):
    revision: int = 0
    active: str = ""  # Empty means automatic top 30, never an empty custom group.
    groups: list[Group] = Field(default_factory=list, max_length=50)
    excluded: list[str] = Field(default_factory=list, max_length=200)

    def validate_catalog(self, catalog: list[dict]) -> None:
        self.active = self.active.strip()
        known = {s["code"] for s in catalog}
        blocked = set(self.excluded)
        if not blocked <= known or len(blocked) != len(self.excluded):
            raise ValueError("排除名单包含未知或重复板块")
        names = {""}
        for group in self.groups:
            group.name = group.name.strip()
            if group.name in names or group.name == "默认市值 Top 30":
                raise ValueError("分组名称不能为空、重复或使用默认名称")
            names.add(group.name)
            codes = set(group.codes)
            if not codes <= known - blocked or len(codes) != len(group.codes):
                raise ValueError("分组中有未知、重复或已排除的行业")
        if self.active not in names:
            raise ValueError("所选分组不存在")

    def selection(self, catalog: list[dict], *, collect: bool = False) -> list[dict]:
        by_code = {s["code"]: s for s in catalog if s["code"] not in self.excluded}
        groups = {g.name: g.codes for g in self.groups}
        codes = list(groups[self.active]) if self.active else list(by_code)[:30]
        if collect:
            for group in self.groups:
                codes.extend(group.codes)
        return [
            {**by_code[code], "rank": rank}
            for rank, code in enumerate(dict.fromkeys(codes), 1) if code in by_code
        ]


class WatchStore:
    def __init__(self, db: sqlite3.Connection):
        self.db = db
        db.execute("""CREATE TABLE IF NOT EXISTS sector_watchlist (
            id INTEGER PRIMARY KEY CHECK(id = 1), settings TEXT NOT NULL,
            catalog TEXT NOT NULL, updated TEXT NOT NULL
        )""")
        row = db.execute("SELECT settings, catalog, updated FROM sector_watchlist WHERE id=1").fetchone()
        self.settings = Watchlist.model_validate_json(row[0]) if row else Watchlist()
        self.catalog = json.loads(row[1]) if row else []
        self.updated = row[2] if row else ""

    def write(self, settings: Watchlist, catalog: list[dict], updated: str) -> None:
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO sector_watchlist VALUES (1, ?, ?, ?)",
                            (settings.model_dump_json(), json.dumps(catalog, ensure_ascii=False), updated))
        self.settings, self.catalog, self.updated = settings, catalog, updated

    def refresh(self, sectors: list[dict], today: date) -> None:
        # Keep saved names if the provider temporarily omits a tracked code.
        keep = set(self.settings.excluded)
        for group in self.settings.groups:
            keep.update(group.codes)
        keep.difference_update(s["code"] for s in sectors)
        missing = [s for s in self.catalog if s["code"] in keep]
        self.write(self.settings, sectors + missing, today.isoformat())

    def save(self, settings: Watchlist) -> None:
        if settings.revision != self.settings.revision:
            raise ValueError("其他窗口已修改分组，请重新载入后再编辑")
        settings.validate_catalog(self.catalog)
        settings.revision += 1
        self.write(settings, self.catalog, self.updated)

    def public(self) -> dict:
        return {
            **self.settings.model_dump(),
            "catalog": [{"code": s["code"], "name": s["name"]} for s in self.catalog],
            "updated": self.updated,
        }

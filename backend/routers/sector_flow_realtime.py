"""REST endpoints for the persistent real-time sector-flow collector."""

from datetime import date, datetime

from fastapi import APIRouter, Query, Request

from services.sector_watchlist import Watchlist

from services.sector_flow_realtime import CST, sector_flow_service

router = APIRouter()


@router.get("/sector-flow/history")
async def get_sector_flow_history(
    watchlist: bool = False,
    trade_date: date | None = Query(None, description="CST trade date"),
    top: int = Query(10, description="Fixed market-cap ranks to return"),
):
    if top not in (10, 30):
        return {"code": 400, "msg": "top must be 10 or 30", "data": None}
    if not sector_flow_service.enabled:
        return {"code": 503, "msg": "sector-flow collector is disabled", "data": None}
    if not sector_flow_service.ready:
        return {"code": 503, "msg": "sector-flow collector is not ready", "data": None}
    today = datetime.now(CST).date()
    data = sector_flow_service.history_data(trade_date or today, None if watchlist else top)
    if watchlist and trade_date is None:
        data["archive_dates"] = sector_flow_service.snapshot_dates_before(today)
    return {"code": 200, "msg": "success", "data": data}


@router.get("/sector-flow/detail-history")
async def get_sector_flow_detail_history(
    watchlist: bool = False,
    trade_date: date | None = Query(None, description="CST trade date"),
    page: int = Query(1, ge=1, description="Six-sector detail page"),
    sector_codes: str | None = Query(None, max_length=4096, description="Comma-separated codes in the selection"),
):
    if not sector_flow_service.enabled:
        return {"code": 503, "msg": "sector-flow collector is disabled", "data": None}
    if not sector_flow_service.ready:
        return {"code": 503, "msg": "sector-flow collector is not ready", "data": None}
    target = trade_date or datetime.now(CST).date()
    return {
        "code": 200,
        "msg": "success",
        "data": sector_flow_service.detail_history_data(
            target, page, watchlist, None if sector_codes is None else set(sector_codes.split(","))
        ),
    }


@router.get("/sector-flow/daily-history")
async def get_sector_flow_daily_history(
    watchlist: bool = False,
    trade_date: date | None = Query(None, description="CST trade date"),
    top: int = Query(30, description="Fixed market-cap ranks to return"),
    days: int = Query(30, description="Daily trading records to return"),
    page: int = Query(1, ge=1, description="Six-sector daily history page"),
    sector_codes: str | None = Query(None, max_length=4096, description="Comma-separated codes in the selection"),
):
    if top != 30 or days != 30:
        return {"code": 400, "msg": "top and days must both be 30", "data": None}
    if not sector_flow_service.enabled:
        return {"code": 503, "msg": "sector-flow collector is disabled", "data": None}
    if not sector_flow_service.ready:
        return {"code": 503, "msg": "sector-flow collector is not ready", "data": None}
    target = trade_date or datetime.now(CST).date()
    data = await sector_flow_service.daily_history_data(
        target,
        None if watchlist else top,
        days,
        page=page,
        sector_codes=None if sector_codes is None else set(sector_codes.split(",")),
    )
    if not data["series"] and watchlist and sector_flow_service.watch.catalog:
        return {"code": 200, "msg": "success", "data": data}
    if not data["series"]:
        return {"code": 503, "msg": "daily sector selection is not ready", "data": data}
    if len(data["failed_codes"]) == len(data["series"]):
        return {"code": 502, "msg": "daily fund-flow upstream is unavailable", "data": data}
    return {"code": 200, "msg": "success", "data": data}


@router.get("/sector-flow/status")
async def get_sector_flow_status():
    return {
        "code": 200,
        "msg": "success",
        "data": {
            "enabled": sector_flow_service.enabled,
            **sector_flow_service.status_data(),
        },
    }


@router.get("/sector-flow/watchlist")
async def read_watchlist():
    if not sector_flow_service.ready:
        return {"code": 503, "msg": "板块服务尚未就绪"}
    data = await sector_flow_service.watchlist_data()
    if not data["catalog"]:
        return {"code": 503, "msg": "行业目录暂不可用，请稍后重试"}
    return {"code": 200, "data": data}


@router.put("/sector-flow/watchlist")
async def update_watchlist(request: Request, settings: Watchlist):
    if request.headers.get("sec-fetch-site") not in (None, "same-origin"):
        return {"code": 403, "msg": "请在本机看板内编辑"}
    if not sector_flow_service.ready:
        return {"code": 503, "msg": "板块服务尚未就绪"}
    try:
        data = await sector_flow_service.save_watchlist(settings)
    except ValueError as error:
        return {"code": 400, "msg": str(error)}
    return {"code": 200, "data": data}

"""HTTP layer: routes, request shapes, error answers, CORS, body limit and response headers."""
# No `from __future__ import annotations` here: FastAPI has to see the real types of the dependencies
# that are defined inside create_app, not their names.
import ipaddress
import logging
import time
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from fastapi import Depends, FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, StrictInt
from starlette.datastructures import MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware

from .config import ROOT, Settings, is_loopback, load_settings
from .db import Database
from .service import CODE_INTERVAL, CODE_TTL, AccountService, ApiError, Auth, Issued
from .sms import SmsSender, build_sender
from .validation import Invalid

log = logging.getLogger("beatlab.account")
BODY_LIMIT = 1024 * 1024
ADMIN_CSP = "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
MAX_ID = 2 ** 63 - 1   # the largest id SQLite stores


def _query_number(value):
    """A query parameter arrives as text, and pydantic compares a float Literal with the text itself, so "1.0"
    would never equal 1.0. Read it as a number first; text that is not one is left for the Literal to refuse."""
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError:
            return value
    return value


Period = Literal["week", "all"]
Difficulty = Literal["easy", "normal"]   # 基础, 进阶
Speed = Annotated[Literal[0.75, 1.0, 1.25], BeforeValidator(_query_number)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CodeRequest(Strict):
    phone: str = Field(max_length=32)


class CodeLogin(Strict):
    phone: str = Field(max_length=32)
    code: str = Field(max_length=16)


class PasswordLogin(Strict):
    phone: str = Field(max_length=32)
    password: str = Field(max_length=256)


class QuickLogin(Strict):
    phone: str = Field(max_length=32)


class AdminLogin(Strict):
    username: str = Field(max_length=64)
    password: str = Field(max_length=256)


class AccountCodeRequest(Strict):
    purpose: Literal["password", "delete"]


class NicknameUpdate(Strict):
    nickname: str = Field(max_length=200)


class PasswordUpdate(Strict):
    newPassword: str = Field(max_length=256)
    currentPassword: str | None = Field(default=None, max_length=256)
    code: str | None = Field(default=None, max_length=16)


class DataUpdate(Strict):
    favorites: Any = None
    history: Any = None
    recording: Any = None
    favOps: Any = None
    clearBefore: Any = None
    recUpdatedAt: Any = None


class DeleteRequest(Strict):
    code: str = Field(max_length=16)


class ScoreSubmit(Strict):
    # Numbers and lists are checked by validation.score_submission: pydantic would turn true into 1.0.
    itemId: str = Field(max_length=80)
    difficulty: str = Field(max_length=16)
    speed: Any
    chartHash: str = Field(max_length=64)
    events: Any
    stats: Any
    duration: Any


class BoardToggle(Strict):
    onBoard: StrictBool  # true or false only: pydantic would read "no" or 0 as an answer


class CircleCreate(Strict):
    name: str = Field(max_length=200)


class JoinCircle(Strict):
    inviteCode: str = Field(max_length=32)


class CircleUpdate(Strict):
    visibility: str = Field(max_length=16)
    memberCap: Any   # checked by validation.member_cap: pydantic would turn true into 1 and "50" into 50


class DismissRecommendation(Strict):
    circleId: StrictInt = Field(ge=1, le=MAX_ID)


class SongBody(Strict):
    title: str | None = Field(default=None, max_length=120)
    artist: str | None = Field(default=None, max_length=120)
    bpm: int | None = None
    difficulty: str | None = Field(default=None, max_length=16)
    audioUrl: str | None = Field(default=None, max_length=500)
    coverUrl: str | None = Field(default=None, max_length=500)
    tags: list[str] | None = None
    status: str | None = Field(default=None, max_length=16)


class LicenseBody(Strict):
    provider: str | None = Field(default=None, max_length=120)
    licenseType: str | None = Field(default=None, max_length=80)
    startsAt: str | None = Field(default=None, max_length=40)
    expiresAt: str | None = Field(default=None, max_length=40)
    status: str | None = Field(default=None, max_length=16)
    note: str | None = Field(default=None, max_length=500)


class ChartBody(Strict):
    difficulty: str | None = Field(default=None, max_length=16)
    noteCount: int | None = None
    durationMs: int | None = None
    data: Any = None
    status: str | None = Field(default=None, max_length=16)


def _error(status: int, code: str, message: str, **extra) -> JSONResponse:
    headers = {"Retry-After": str(extra["retryAfter"])} if "retryAfter" in extra else None
    return JSONResponse({"error": {"code": code, "message": message, **extra}}, status_code=status, headers=headers)


class Guard:
    """Sits inside CORS so its answers stay readable by the page: body size limit, response headers,
    and a plain JSON answer instead of a traceback when something unexpected fails.

    local_only (development): the request must name this machine in its Host header. A web page elsewhere
    that re-points its own domain at 127.0.0.1 would otherwise be "same origin" with this service and could
    read the demo codes."""

    def __init__(self, app, limit: int = BODY_LIMIT, local_only: bool = False):
        self.app = app
        self.limit = limit
        self.local_only = local_only

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope.get("path", "")
        started = too_large = False

        async def guarded_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                headers["Referrer-Policy"] = "no-referrer"
                if path.startswith("/admin"):
                    headers["Content-Security-Policy"] = ADMIN_CSP
                    headers["X-Frame-Options"] = "DENY"
                    headers["Cache-Control"] = "no-cache"
                else:
                    headers["Cache-Control"] = "no-store"
            await send(message)

        async def reply(response: JSONResponse):
            await response(scope, receive, guarded_send)

        request_headers = dict(scope["headers"])
        if self.local_only:
            try:
                named = urlsplit("//" + request_headers.get(b"host", b"").decode("latin-1")).hostname or ""
            except ValueError:
                named = ""
            if not is_loopback(named):
                await reply(_error(403, "forbidden_host", "开发模式只接受本机地址的访问"))
                return
        declared = request_headers.get(b"content-length")
        if declared is not None and (not declared.isdigit() or int(declared) > self.limit):
            await reply(_error(413, "body_too_large", "请求内容过大"))
            return
        received = 0

        async def limited_receive():
            nonlocal received, too_large
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.limit:  # no Content-Length: counted as it arrives
                    too_large = True
                    return {"type": "http.request", "body": b"", "more_body": False}
            return message

        async def app_send(message):
            if not too_large:  # what the app made of a cut-off body is replaced below
                await guarded_send(message)

        try:
            await self.app(scope, limited_receive, app_send)
        except Exception:
            if too_large:
                pass
            elif started:
                raise
            else:
                log.exception("unhandled error on %s", path)
                await reply(_error(500, "server_error", "服务出错了，请稍后再试"))
                return
        if too_large and not started:
            await reply(_error(413, "body_too_large", "请求内容过大"))


def create_app(settings: Settings | None = None, *, clock=time.time, sender: SmsSender | None = None) -> FastAPI:
    settings = settings or load_settings()
    service = AccountService(settings, Database(settings.db_path), sender or build_sender(settings), clock)
    service.startup()

    app = FastAPI(title="BEATLAB account service", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.service = service
    app.state.settings = settings
    app.add_middleware(Guard, local_only=not settings.production)
    # Added last, so it is outermost. No credentials: the page sends its token in a header, never a cookie.
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.allowed_origins),
                       allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Authorization", "Content-Type"], max_age=600)

    @app.exception_handler(ApiError)
    def api_error(_request, error: ApiError):
        return _error(error.status, error.code, error.message, **error.extra)

    @app.exception_handler(Invalid)
    def invalid(_request, error: Invalid):
        return _error(400, error.code, error.message)

    @app.exception_handler(RequestValidationError)
    def bad_request(_request, _error_detail):
        return _error(400, "invalid_request", "请求内容不符合要求")

    @app.exception_handler(StarletteHTTPException)
    def http_error(_request, error: StarletteHTTPException):
        code = {404: "not_found", 405: "method_not_allowed"}.get(error.status_code, "http_error")
        return _error(error.status_code, code, "没有这个地址" if error.status_code == 404 else "请求没有被接受")

    def peer(request: Request) -> str:
        return request.client.host if request.client else ""

    def client_ip(request: Request) -> str:
        address = peer(request)
        if settings.trust_proxy and is_loopback(address):
            # Only our own reverse proxy can reach the loopback port; it sets X-Real-IP itself.
            forwarded = request.headers.get("x-real-ip", "").strip()
            try:
                return str(ipaddress.ip_address(forwarded))
            except ValueError:
                pass
        return address or "unknown"

    def on_this_machine(request: Request) -> bool:
        """Straight from this machine: never through a proxy."""
        proxied = any(name in request.headers for name in ("x-forwarded-for", "x-real-ip", "forwarded"))
        return is_loopback(peer(request)) and not proxied

    # The test sign-in (phone alone, no code) exists only where the demo code would be shown on the page anyway:
    # a development service in demo mode. A production service refuses demo mode, so it never has the route.
    test_login = not settings.production and settings.sms_mode == "demo"

    def issued(request: Request, result: Issued) -> dict:
        body = {"expiresIn": result.expires_in, "retryAfter": result.retry_after}
        # Demo only, and only to a page on this very machine.
        if settings.sms_mode == "demo" and on_this_machine(request):
            body["demoCode"] = result.code
        return body

    def signed_in(request: Request) -> Auth:
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise ApiError(401, "unauthorized", "请先登录")
        return service.authenticate(token.strip())

    Signed = Annotated[Auth, Depends(signed_in)]

    def member(auth: Signed) -> Auth:
        if auth.kind != "user":  # the fixed admin account has no profile, password or practice data of its own
            raise ApiError(403, "not_an_account", "固定管理员账号没有个人资料和练习数据")
        return auth

    Member = Annotated[Auth, Depends(member)]
    Page = Annotated[int, Query(ge=1, le=100000)]

    @app.get("/")
    def root():
        return {"service": "beatlab-account"}

    @app.get("/api/health")
    def health():
        return {"ok": True}

    @app.get("/api/config")
    def public_config(request: Request):
        return {"smsMode": settings.sms_mode, "codeLength": 6, "codeTtl": CODE_TTL, "codeInterval": CODE_INTERVAL,
                "passwordMin": 8, "adminLogin": bool(settings.admin_user),
                "testLogin": test_login and on_this_machine(request)}

    @app.post("/api/auth/code")
    def auth_code(body: CodeRequest, request: Request):
        return issued(request, service.send_login_code(body.phone, client_ip(request)))

    @app.post("/api/auth/login")
    def auth_login(body: CodeLogin, request: Request):
        token, user, created = service.login_with_code(body.phone, body.code, client_ip(request))
        return {"token": token, "user": user, "isNew": created}

    @app.post("/api/auth/login/password")
    def auth_login_password(body: PasswordLogin, request: Request):
        token, user = service.login_with_password(body.phone, body.password, client_ip(request))
        return {"token": token, "user": user}

    if test_login:
        @app.post("/api/auth/login/test")
        def auth_login_test(body: QuickLogin, request: Request):
            if not on_this_machine(request):
                raise ApiError(404, "not_found", "没有这个地址")
            token, user, created = service.login_for_test(body.phone)
            return {"token": token, "user": user, "isNew": created}

    @app.post("/api/admin/login")
    def admin_login(body: AdminLogin, request: Request):
        token, user = service.admin_login(body.username, body.password, client_ip(request))
        return {"token": token, "user": user}

    @app.post("/api/auth/logout")
    def auth_logout(auth: Signed):
        service.logout(auth)
        return {"ok": True}

    @app.get("/api/account")
    def account(auth: Member):
        return {"user": service.profile(auth)}

    @app.patch("/api/account")
    def account_rename(body: NicknameUpdate, auth: Member):
        return {"user": service.rename(auth, body.nickname)}

    @app.post("/api/account/code")
    def account_code(body: AccountCodeRequest, request: Request, auth: Member):
        return issued(request, service.send_account_code(auth, body.purpose, client_ip(request)))

    @app.put("/api/account/password")
    def account_password(body: PasswordUpdate, request: Request, auth: Member):
        return {"user": service.set_password(auth, body.newPassword, body.currentPassword, body.code, client_ip(request))}

    @app.get("/api/account/data")
    def account_data(auth: Member):
        return service.get_data(auth)

    @app.put("/api/account/data")
    def account_data_save(body: DataUpdate, auth: Member):
        return service.put_data(auth, {name: getattr(body, name) for name in body.model_fields_set})

    @app.post("/api/account/delete")
    def account_delete(body: DeleteRequest, request: Request, auth: Member):
        service.delete_account(auth, body.code, client_ip(request))
        return {"ok": True}

    @app.patch("/api/account/board")
    def account_board(body: BoardToggle, auth: Member):
        return {"user": service.toggle_board(auth, body.onBoard)}

    @app.post("/api/scores")
    def score_submit(body: ScoreSubmit, auth: Member):
        return {"score": service.submit_score(auth, body.model_dump())}

    @app.get("/api/leaderboard/{item_id}")
    def leaderboard(item_id: str, period: Period = "all", difficulty: Difficulty = "normal", speed: Speed = 1.0):
        return service.get_leaderboard(item_id, difficulty, speed, period)

    @app.get("/api/leaderboard/{item_id}/me")
    def leaderboard_me(item_id: str, auth: Member, period: Period = "all", difficulty: Difficulty = "normal",
                       speed: Speed = 1.0, circleId: Annotated[int | None, Query(ge=1, le=MAX_ID)] = None):
        return {"best": service.get_my_best(auth, item_id, difficulty, speed, period, circleId)}

    @app.get("/api/champions")
    def champions(period: Period = "all", difficulty: Difficulty = "easy", speed: Speed = 1.0):
        # The covers show 基础 at 1× unless the page asks for another board.
        return service.get_champions(difficulty, speed, period)

    @app.post("/api/circles")
    def circle_create(body: CircleCreate, auth: Member):
        return {"circle": service.create_circle(auth, body.name)}

    @app.get("/api/circles")
    def circles(auth: Member):
        return {"circles": service.list_circles(auth)}

    @app.post("/api/circles/join")
    def circle_join(body: JoinCircle, auth: Member):
        return {"circle": service.join_circle(auth, body.inviteCode)}

    # Before /api/circles/{circle_id}: otherwise "recommended" would be read as a circle id.
    @app.get("/api/circles/recommended")
    def circles_recommended(auth: Member):
        return {"circles": service.recommended_circles(auth)}

    @app.post("/api/circles/recommended/dismiss")
    def circles_recommended_dismiss(body: DismissRecommendation, auth: Member):
        service.dismiss_recommendation(auth, body.circleId)
        return {"ok": True}

    @app.get("/api/circles/{circle_id}")
    def circle(circle_id: int, auth: Member):
        return service.get_circle(auth, circle_id)

    @app.patch("/api/circles/{circle_id}")
    def circle_update(circle_id: int, body: CircleUpdate, auth: Member):
        return {"circle": service.update_circle(auth, circle_id, body.visibility, body.memberCap)}

    @app.post("/api/circles/{circle_id}/join")
    def circle_join_open(circle_id: int, auth: Member):
        return {"circle": service.join_open_circle(auth, circle_id)}

    @app.delete("/api/circles/{circle_id}")
    def circle_disband(circle_id: int, auth: Member):
        service.disband_circle(auth, circle_id)
        return {"ok": True}

    @app.delete("/api/circles/{circle_id}/leave")
    def circle_leave(circle_id: int, auth: Member):
        service.leave_circle(auth, circle_id)
        return {"ok": True}

    @app.delete("/api/circles/{circle_id}/members/{user_id}")
    def circle_kick(circle_id: int, user_id: int, auth: Member):
        service.kick_member(auth, circle_id, user_id)
        return {"ok": True}

    @app.get("/api/circles/{circle_id}/leaderboard/{item_id}")
    def circle_leaderboard(circle_id: int, item_id: str, auth: Member, period: Period = "all",
                           difficulty: Difficulty = "normal", speed: Speed = 1.0):
        return service.get_circle_leaderboard(auth, circle_id, item_id, difficulty, speed, period)

    @app.get("/api/admin/users")
    def admin_users(auth: Signed, query: Annotated[str, Query(max_length=40)] = "",
                    status: Annotated[str, Query(max_length=16)] = "", page: Page = 1,
                    pageSize: Annotated[int, Query(ge=1, le=100)] = 20):
        return service.admin_users(auth, query, status, page, pageSize)

    @app.post("/api/admin/users/{user_id}/{action}")
    def admin_action(user_id: int, action: Literal["disable", "enable", "logout", "clear-password"], auth: Signed):
        return {"user": service.admin_act(auth, user_id, action)}

    @app.delete("/api/admin/users/{user_id}")
    def admin_delete(user_id: int, auth: Signed):
        service.admin_act(auth, user_id, "delete")
        return {"ok": True}

    @app.get("/api/admin/audit")
    def admin_audit(auth: Signed, page: Page = 1, pageSize: Annotated[int, Query(ge=1, le=100)] = 50):
        return service.admin_audit(auth, page, pageSize)

    @app.get("/api/admin/me")
    def admin_me(auth: Signed):
        return {"user": service.admin_profile(auth)}

    @app.get("/api/admin/overview")
    def admin_overview(auth: Signed):
        return service.admin_overview(auth)

    @app.get("/api/admin/songs")
    def admin_songs(auth: Signed, query: Annotated[str, Query(max_length=120)] = "",
                    status: Annotated[str, Query(max_length=16)] = "", page: Page = 1,
                    pageSize: Annotated[int, Query(ge=1, le=100)] = 20):
        return service.admin_songs(auth, query, status, page, pageSize)

    @app.post("/api/admin/songs")
    def admin_song_create(body: SongBody, auth: Signed):
        return {"song": service.admin_song_create(auth, body.model_dump(exclude_unset=True))}

    @app.get("/api/admin/songs/{song_id}")
    def admin_song(song_id: int, auth: Signed):
        return {"song": service.admin_song(auth, song_id)}

    @app.patch("/api/admin/songs/{song_id}")
    def admin_song_update(song_id: int, body: SongBody, auth: Signed):
        return {"song": service.admin_song_update(auth, song_id, body.model_dump(exclude_unset=True))}

    @app.delete("/api/admin/songs/{song_id}")
    def admin_song_delete(song_id: int, auth: Signed):
        service.admin_song_delete(auth, song_id)
        return {"ok": True}

    @app.post("/api/admin/songs/{song_id}/licenses")
    def admin_license_create(song_id: int, body: LicenseBody, auth: Signed):
        return {"license": service.admin_license_create(auth, song_id, body.model_dump(exclude_unset=True))}

    @app.patch("/api/admin/licenses/{license_id}")
    def admin_license_update(license_id: int, body: LicenseBody, auth: Signed):
        return {"license": service.admin_license_update(auth, license_id, body.model_dump(exclude_unset=True))}

    @app.delete("/api/admin/licenses/{license_id}")
    def admin_license_delete(license_id: int, auth: Signed):
        service.admin_license_delete(auth, license_id)
        return {"ok": True}

    @app.post("/api/admin/songs/{song_id}/charts")
    def admin_chart_create(song_id: int, body: ChartBody, auth: Signed):
        return {"chart": service.admin_chart_create(auth, song_id, body.model_dump(exclude_unset=True))}

    @app.get("/api/admin/charts/{chart_id}")
    def admin_chart(chart_id: int, auth: Signed):
        return {"chart": service.admin_chart(auth, chart_id)}

    @app.patch("/api/admin/charts/{chart_id}")
    def admin_chart_update(chart_id: int, body: ChartBody, auth: Signed):
        return {"chart": service.admin_chart_update(auth, chart_id, body.model_dump(exclude_unset=True))}

    @app.delete("/api/admin/charts/{chart_id}")
    def admin_chart_delete(chart_id: int, auth: Signed):
        service.admin_chart_delete(auth, chart_id)
        return {"ok": True}

    app.mount("/admin", StaticFiles(directory=ROOT / "web" / "admin", html=True), name="admin")
    return app

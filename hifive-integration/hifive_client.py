"""Small allowlisted adapter for hifive-openapi==4.2.0.2.

Credentials are supplied by the caller and never logged or persisted here.
The official SDK owns signing, HTTP methods, and transport. In particular its
``version`` instance attribute is retained in both the signed request parameters
and the request body/query, as well as in the X-HF-Version header.

This module requests metadata or expiring playback URLs; it never downloads or
caches audio. TrafficReportListen is the only reporting operation and is called
only when explicitly requested by the caller. No purchase/order API is exposed.
Its duration field is passed through from the caller; the provider must confirm
whether the contract expects media duration or consumed playback duration.
"""

from __future__ import annotations

from collections.abc import Mapping
import re
from typing import Any


SDK_REQUIREMENT = "hifive-openapi==4.2.0.2"
GATEWAY = "https://gateway-open.haifanwu.com"


class HifiveValidationError(ValueError):
    """Invalid local input; messages never include supplied values."""


class HifiveDependencyError(RuntimeError):
    """The required official SDK is unavailable or incompatible."""


class HifiveRequestError(RuntimeError):
    """Sanitized transport/SDK error without the original exception chain."""


_SCHEMAS = {
    "SearchMusic": {
        "class": "HFSearchMusicRequest", "required": (), "paged": True,
        "fields": (
            "keyword", "language", "priceFromCent", "priceToCent", "bpmFrom",
            "bpmTo", "durationFrom", "durationTo", "tagIds", "duration",
            "page", "pageSize", "levels", "searchFiled", "searchSmart",
        ),
    },
    "Channel": {
        "class": "HFChannelRequest", "required": (), "fields": (),
    },
    "ChannelSheet": {
        "class": "HFChannelSheetRequest", "required": ("groupId",),
        "fields": ("groupId", "recoNum", "language", "page", "pageSize"),
        "paged": True,
    },
    "SheetMusic": {
        "class": "HFSheetMusicRequest", "required": ("sheetId",),
        "fields": ("sheetId", "language", "page", "pageSize"), "paged": True,
    },
    "TrafficTrial": {
        "class": None, "required": ("musicId",), "fields": ("musicId",),
    },
    "TrafficHQListen": {
        "class": "HFTrafficHQListenRequest", "required": ("musicId",),
        "fields": ("musicId", "audioFormat", "audioRate"),
    },
    "TrafficReportListen": {
        "class": "HFTrafficReportListenRequest",
        "required": ("musicId", "audioFormat", "audioRate", "timestamp", "duration"),
        "fields": ("musicId", "audioFormat", "audioRate", "timestamp", "duration"),
    },
}
SUPPORTED_ACTIONS = tuple(_SCHEMAS)
_NONNEGATIVE_INTS = {
    "priceFromCent", "priceToCent", "bpmFrom", "bpmTo", "durationFrom",
    "durationTo", "duration", "recoNum", "searchSmart",
}
_AUDIO_PAIRS = {("mp3", "128"), ("mp3", "320"), ("aac", "128"), ("aac", "320")}


def _integer(value: Any, minimum: int, maximum: int | None, name: str) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise HifiveValidationError(f"{name} must be an integer.")
    text = str(value).strip()
    if not re.fullmatch(r"[0-9]{1,16}", text):
        raise HifiveValidationError(f"{name} must be an integer.")
    number = int(text)
    if number < minimum or (maximum is not None and number > maximum):
        raise HifiveValidationError(f"{name} is outside its allowed range.")
    return str(number)


def _credential(value: Any, name: str, limit: int) -> str:
    if not isinstance(value, str) or not value or len(value) > limit:
        raise HifiveValidationError(f"{name} is required and must be a bounded string.")
    if any(ord(char) < 33 or ord(char) > 126 for char in value):
        raise HifiveValidationError(f"{name} must contain printable ASCII without spaces.")
    return value


def validate_params(action: str, params: Mapping[str, Any] | None = None) -> dict[str, str]:
    """Normalize SDK lowerCamelCase and documented UpperCamelCase names.

    Empty optional values are omitted before signing. Duplicate aliases and
    authentication/transport overrides are rejected. Page starts at 1; PageSize
    defaults to 10 and is restricted to 5–20 for this integration.
    """
    if not isinstance(action, str) or action not in _SCHEMAS:
        raise HifiveValidationError("This HIFIVE action is not allowed.")
    if params is not None and not isinstance(params, Mapping):
        raise HifiveValidationError("params must be a mapping.")
    schema = _SCHEMAS[action]
    aliases = {alias: field for field in schema["fields"] for alias in (field, field[0].upper() + field[1:])}
    normalized: dict[str, str] = {}
    seen: set[str] = set()
    for key, value in (params or {}).items():
        if not isinstance(key, str) or key not in aliases:
            raise HifiveValidationError("An unsupported parameter was supplied.")
        field = aliases[key]
        if field in seen:
            raise HifiveValidationError("Duplicate parameter aliases are not allowed.")
        seen.add(field)
        if value is None or (isinstance(value, str) and not value.strip()):
            continue
        if isinstance(value, bool) or not isinstance(value, (str, int)):
            raise HifiveValidationError(f"{field} must be a string or integer.")
        text = str(value).strip()
        if len(text) > 512 or any(ord(char) < 32 or ord(char) == 127 for char in text):
            raise HifiveValidationError(f"{field} contains unsupported text.")
        normalized[field] = text

    if schema.get("paged"):
        normalized.setdefault("page", "1")
        normalized.setdefault("pageSize", "10")
        normalized["page"] = _integer(normalized["page"], 1, None, "page")
        normalized["pageSize"] = _integer(normalized["pageSize"], 5, 20, "pageSize")
    if action == "TrafficHQListen":
        normalized.setdefault("audioFormat", "mp3")
        normalized.setdefault("audioRate", "128")
    for field in schema["required"]:
        if field not in normalized:
            raise HifiveValidationError(f"{field} is required.")
    for field in _NONNEGATIVE_INTS.intersection(normalized):
        maximum = 1 if field == "searchSmart" else 10 if field == "recoNum" else None
        normalized[field] = _integer(normalized[field], 0, maximum, field)
    if "timestamp" in normalized:
        normalized["timestamp"] = _integer(normalized["timestamp"], 1, None, "timestamp")
    for lower, upper in (("priceFromCent", "priceToCent"), ("bpmFrom", "bpmTo"), ("durationFrom", "durationTo")):
        if lower in normalized and upper in normalized and int(normalized[lower]) > int(normalized[upper]):
            raise HifiveValidationError(f"{lower} must not exceed {upper}.")
    if "audioFormat" in normalized:
        normalized["audioFormat"] = normalized["audioFormat"].lower()
        if (normalized["audioFormat"], normalized.get("audioRate")) not in _AUDIO_PAIRS:
            raise HifiveValidationError("Unsupported audioFormat/audioRate combination.")
    return normalized


class HifiveClient:
    """Synchronous SDK adapter. ``call`` returns the unmodified provider dict.

    No retry is performed: one call makes at most one provider request. API
    business errors (for example code 401) remain in the returned dictionary.
    Transport failures raise HifiveRequestError with a sanitized message.
    """

    def __init__(self, app_id: str, server_code: str, client_id: str,
                 version: str = "V4.2.0", *, timeout: int = 12) -> None:
        self._app_id = _credential(app_id, "app_id", 128)
        self._server_code = _credential(server_code, "server_code", 512)
        self._client_id = _credential(client_id, "client_id", 128)
        if version not in ("V4.2.0", "V4.1.2", "V4.1.1"):
            raise HifiveValidationError("Unsupported API version.")
        self._version = version
        self._timeout = int(_integer(timeout, 1, 15, "timeout"))

    def call(self, action: str, params: Mapping[str, Any] | None = None) -> dict[str, Any]:
        values = validate_params(action, params)
        try:
            import hifive
            import hifive.api
            from hifive.api.base import RestApi
        except Exception:
            raise HifiveDependencyError(f"Install {SDK_REQUIREMENT} and its dependencies.") from None

        # The pinned Python package has HFTrialRequest with action="Trial".
        # The current playback docs instead require action="TrafficTrial".
        # This tiny request declaration delegates signing/HTTP to RestApi.
        if action == "TrafficTrial":
            class TrafficTrialRequest(RestApi):
                def __init__(self) -> None:
                    super().__init__(GATEWAY, method="GET")
                    self.clientId = None
                    self.musicId = None

                def getapiname(self) -> str:
                    return "TrafficTrial"

            request_type = TrafficTrialRequest
        else:
            request_type = getattr(hifive.api, _SCHEMAS[action]["class"], None)
            if request_type is None:
                raise HifiveDependencyError(f"The SDK is incompatible; install {SDK_REQUIREMENT}.")
        try:
            request = request_type() if action == "TrafficTrial" else request_type(GATEWAY)
            request.set_app_info(hifive.appinfo(self._app_id, self._server_code))
            request.set_app_version(self._version)
            request.clientId = self._client_id
            for field, value in values.items():
                setattr(request, field, value)
            result = request.getResponse(timeout=self._timeout)
        except Exception:
            # SDK/requests exceptions can contain signed URLs and headers.
            raise HifiveRequestError("The HIFIVE request failed; check network or server configuration.") from None
        if not isinstance(result, dict):
            raise HifiveRequestError("HIFIVE returned an unexpected response format.")
        return result

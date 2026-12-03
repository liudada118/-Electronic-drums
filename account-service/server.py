"""Starts the BEATLAB account service. Settings come from the environment and .env.local (see .env.example)."""
from __future__ import annotations

import argparse
import dataclasses
import sys

import uvicorn

from account_service.api import create_app
from account_service.config import ConfigError, load_settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, help="overrides ACCOUNT_PORT")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        # A console that cannot show Chinese must not turn a log line into a failed request.
        stream.reconfigure(errors="backslashreplace")
    try:
        settings = load_settings()
        if args.port:
            settings = dataclasses.replace(settings, port=args.port)
        app = create_app(settings)
    except (ConfigError, RuntimeError) as error:
        raise SystemExit(f"BEATLAB 账号服务没有启动：{error}")
    print(f"BEATLAB account service: http://{settings.host}:{settings.port}"
          f"  (env={settings.env}, sms={settings.sms_mode}, "
          f"admin={'fixed account' if settings.admin_user else f'{len(settings.admin_phones)} phone(s)'})", flush=True)
    if settings.sms_mode == "demo":
        print("演示模式：不发送短信，验证码会显示在页面和这个窗口里。不能对外提供服务。", file=sys.stderr, flush=True)
    # proxy_headers off: the client address is taken from X-Real-IP only when ACCOUNT_TRUST_PROXY says so.
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info", proxy_headers=False, server_header=False)


if __name__ == "__main__":
    main()

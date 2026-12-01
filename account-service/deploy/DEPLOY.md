# 部署到 Linux 服务器

**这份说明和同目录的两个模板没有在服务器上实际执行过。** 它们是按服务的配置规则写的，第一次部署时请逐步核对，遇到与实际不符的地方以实际为准并改正这份说明。

部署后的结构：nginx 对外提供 HTTPS，把请求转给只监听本机 `127.0.0.1:8767` 的账号服务；服务由 systemd 管理，数据在一个 SQLite 文件里。

## 准备

- 一台 Linux 服务器，Python 3.11（开发和测试用的版本；3.10 以下不能运行），nginx。
- 一个指向服务器的域名和它的 HTTPS 证书。下文用 `account.example.com` 代替。
- 在中国大陆的服务器上对外提供网站服务，域名需要先完成备案。

## 步骤

1. **放置文件。** 把 `account-service` 目录复制到服务器的 `/opt/beatlab-account`。不要复制 `.venv`、`data`、`.env.local`、`tests`。

2. **建运行账户和虚拟环境。**

   ```bash
   sudo useradd --system --home /opt/beatlab-account --shell /usr/sbin/nologin beatlab
   cd /opt/beatlab-account
   sudo python3.11 -m venv .venv
   sudo .venv/bin/pip install -r requirements.txt
   sudo mkdir -p data
   sudo chown -R beatlab:beatlab data
   ```

3. **写配置** `/opt/beatlab-account/.env.local`：

   ```text
   ACCOUNT_ENV=production
   ACCOUNT_SECRET=<运行 python3 -c "import secrets; print(secrets.token_hex(32))" 得到的字符串>
   ACCOUNT_SMS_MODE=console
   ACCOUNT_ADMIN_PHONES=<管理员手机号，逗号分隔>
   ACCOUNT_ALLOWED_ORIGINS=<页面所在的来源，逗号分隔，见下文>
   ACCOUNT_TRUST_PROXY=1
   ```

   ```bash
   sudo chown root:beatlab .env.local && sudo chmod 640 .env.local
   ```

   - `ACCOUNT_SECRET` 定下来之后不要随意更换，也不要外传。
   - `ACCOUNT_SMS_MODE=console` 是内部测试用的：验证码只写在服务日志里（`journalctl -u beatlab-account`），由能看日志的人转告测试者。**对外开放之前必须接入真实短信**（见上级目录 README 的「接入真实短信」）。生产环境下服务拒绝以 `demo` 模式启动。
   - `ACCOUNT_TRUST_PROXY=1` 让服务按 nginx 写入的 `X-Real-IP` 区分访问者；不设的话所有人共用一份频率限额。只有在服务前面确实有自己的 nginx 时才能设为 1。

4. **安装并启动服务。**

   ```bash
   sudo cp deploy/beatlab-account.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now beatlab-account
   systemctl status beatlab-account
   curl http://127.0.0.1:8767/api/health        # 应返回 {"ok":true}
   ```

   配置有问题时服务不会启动，原因在 `journalctl -u beatlab-account` 的最后几行里。

5. **配置 nginx。** 把 `deploy/nginx-beatlab-account.conf` 复制到 nginx 的站点目录，把其中的 `account.example.com` 和证书路径换成实际的，然后：

   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   curl https://account.example.com/api/health
   ```

   建议启用模板里注释掉的那一段，只允许自己的地址访问 `/admin/` 和 `/api/admin/`。

6. **让页面找到服务。**

   - 在 `app-prototype/index.html` 里填上服务地址：`<meta name="beatlab-account-api" content="https://account.example.com">`。地址必须是 https。
   - 页面所在的来源要写进 `ACCOUNT_ALLOWED_ORIGINS`。来源是页面地址里「协议 + 域名 + 端口」那一段，例如电脑上的预览是 `http://127.0.0.1:8765`，安卓应用里的页面是 `http://127.0.0.1:38765`。改完重启服务。
   - 安卓应用要用账号，除了以上两点还需要重新打包；这一步没有做过，也没有在真机上验证过。

## 备份

数据只有一个文件 `data/accounts.sqlite3`。服务运行时不要直接复制它，用下面的命令得到一份一致的副本，再把副本存到别处：

```bash
cd /opt/beatlab-account
sudo -u beatlab .venv/bin/python -c "import sqlite3; s = sqlite3.connect('data/accounts.sqlite3'); d = sqlite3.connect('data/backup.sqlite3'); s.backup(d); d.close(); s.close()"
```

恢复：停止服务，用备份文件替换 `data/accounts.sqlite3`（同时删除旁边的 `-wal` 和 `-shm` 文件），再启动。

备份里有手机号和练习数据，请按个人信息对待。

## 升级与回退

1. 先备份数据库（见上）。
2. 停止服务，把新版本的文件覆盖到 `/opt/beatlab-account`（保留 `.venv`、`data`、`.env.local`），依赖有变化时重新执行 `pip install -r requirements.txt`，再启动。
3. 新版本如果改了表结构，会在启动时自动升级数据库。升级后的数据库旧版本程序无法使用（会拒绝启动）；要回退程序，需要同时换回升级前的数据库备份，备份之后产生的数据会丢失。

## 对外开放之前的检查

- [ ] 已接入真实短信，`ACCOUNT_SMS_MODE` 不再是 `console`
- [ ] 用户协议、隐私政策和注册时的同意步骤已经就绪
- [ ] 管理后台只能从自己的地址访问
- [ ] 数据库有定期备份，并且试过一次恢复
- [ ] `ACCOUNT_ALLOWED_ORIGINS` 里只有自己的页面来源
- [ ] 在真实的手机网络下走过一遍注册、登录、改密码、注销

# 司機雜費報銷與審批管理系統 — Linux VPS 部署、更新與備份指南

本文件說明如何將本系統（React + Vite + Express + SQLite）部署至獨立 Linux VPS（以 **Ubuntu 22.04 / 24.04 LTS** 為例），並涵蓋 **Cloudflare SSL/Nginx 反向代理、程式碼更新、資料庫熱備份與災難還原**。

---

## 目錄

1. [建議 VPS 配置與環境需求](#1-建議-vps-配置與環境需求)
2. [首次安裝與部署（/var/www/driver-expense）](#2-首次安裝與部署varwwwdriver-expense)
3. [Cloudflare DNS / SSL 與 Nginx 反向代理設定](#3-cloudflare-dns--ssl-與-nginx-反向代理設定)
4. [系統安全與上線前必做檢查](#4-系統安全與上線前必做檢查)
5. [程式碼更新指引（GitHub 同步）](#5-程式碼更新指引github-同步)
6. [資料備份與還原指南（支援 SQLite WAL 熱備份）](#6-資料備份與還原指南支援-sqlite-wal-熱備份)
7. [日常維運與常見錯誤排查](#7-日常維運與常見錯誤排查)

---

## 1. 建議 VPS 配置與環境需求

| 項目 | 建議規格 | 說明 |
| :--- | :--- | :--- |
| **作業系統** | Ubuntu 22.04 LTS 或 24.04 LTS | 套件與編譯環境最穩定 |
| **CPU / 記憶體** | 2 vCPU / 2 GB ~ 4 GB RAM | 供 Node.js、SQLite 與 Nginx 穩定運作 |
| **硬碟空間** | 40 GB+ SSD | 憑證圖片經前端壓縮後 < 1MB/張，依保存 1 年估算容量充足 |
| **Node.js** | **v22.18+ LTS**（推薦 v22.x） | 原生支援直接執行 `node server.ts` |
| **網域與 HTTPS** | 網域 + Cloudflare（或 Certbot） | **手機鏡頭掃描條碼必須在 HTTPS 環境下方可使用** |

> **架構限制提醒**：本系統使用本地 SQLite（`./data/database.sqlite`）、本地圖片儲存（`./data/uploads/`）與 `node-cron` 排程，因此 PM2 **必須使用單進程 `fork` 模式（`instances: 1`）**，切勿開啟 `cluster` 多進程模式。

---

## 2. 首次安裝與部署（`/var/www/driver-expense`）

以下指令預設以 `root` 身份在 Ubuntu VPS 執行。

### 2.1 安裝系統必要套件與 Node.js 22

```bash
apt update && apt upgrade -y
apt install -y curl git build-essential python3 nginx ufw

# 安裝 Node.js 22.x
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# 確認版本（建議 Node >= 22.18）
node -v
npm -v

# 全域安裝 PM2 進程管理工具
npm install -g pm2
```

*(註：`build-essential` 與 `python3` 用於編譯 `better-sqlite3` 原生模組。)*

### 2.2 下載程式碼至 `/var/www/driver-expense`

```bash
mkdir -p /var/www
cd /var/www
git clone https://github.com/kentkwong1985-jpg/drivermiscellaneousexpenses.git driver-expense
cd /var/www/driver-expense
```

*(若為私有 Repository，請依提示輸入 GitHub 帳號與 Personal Access Token。)*

### 2.3 安裝依賴與編譯前端

```bash
cd /var/www/driver-expense

# 註：因專案未鎖定 package-lock.json，請使用 npm install 而非 npm ci；
# 並加上 --legacy-peer-deps 避開 vite 與 esbuild 選用相依版本衝突
npm install --legacy-peer-deps

# 編譯 React 前端至 dist/ 目錄
npm run build
```

### 2.4 設定環境變數 `.env`

若 VPS 上 `3000` 埠已被其他程式佔用，可於 `.env` 指定其他埠號（以下以 **`3001`** 為例）：

```bash
# 先產生一組高強度隨機 JWT_SECRET
openssl rand -hex 32
```

建立 `/var/www/driver-expense/.env`：

```bash
cat << 'EOF' > /var/www/driver-expense/.env
NODE_ENV=production
PORT=3001
IMAGE_RETENTION_DAYS=365
JWT_SECRET=請替換成上面openssl產生的64字元隨機字串
EOF

chmod 600 /var/www/driver-expense/.env
```

### 2.5 建立 PM2 設定檔並啟動服務

建立 `/var/www/driver-expense/ecosystem.config.cjs`：

```bash
cat << 'EOF' > /var/www/driver-expense/ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: 'driver-expense',
      cwd: '/var/www/driver-expense',
      script: 'server.ts',
      interpreter: 'node',
      exec_mode: 'fork',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        PORT: 3001
      }
    }
  ]
};
EOF
```

*(若你的 Node.js 版本低於 22.18，請將 `interpreter: 'node'` 改為 `interpreter: './node_modules/.bin/tsx'`。)*

啟動服務並設定開機自動啟動：

```bash
cd /var/www/driver-expense
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup

# 確認本機服務健康狀態
curl http://127.0.0.1:3001/api/health
# 預期回傳：{"ok":true}
```

---

## 3. Cloudflare DNS / SSL 與 Nginx 反向代理設定

建議架構：**瀏覽器 ⇄ (HTTPS) ⇄ Cloudflare ⇄ (HTTPS 源站憑證) ⇄ VPS Nginx (443) ⇄ 本機 Node.js (3001)**

### 3.1 Cloudflare 後台設定

1. **新增 DNS 紀錄（DNS → Records）**：
   - **Type**：`A`
   - **Name**：子網域名稱（例如 `expense`，網址即為 `expense.yourdomain.com`）
   - **IPv4 address**：VPS 公網 IP
   - **Proxy status**：開啟 **Proxied（橙色雲朵）**
2. **產生源伺服器憑證（SSL/TLS → Origin Server → Create Certificate）**：
   - 保持預設（RSA 2048、Validity **15 years**），建立後保存 **Origin Certificate** 與 **Private Key**。
3. **SSL/TLS 模式（SSL/TLS → Overview）**：
   - 選擇 **Full (Strict)（完整 - 嚴格）** *(切勿選 Flexible)*。
4. **強制 HTTPS（SSL/TLS → Edge Certificates）**：
   - 開啟 **Always Use HTTPS**。
5. **（建議）關閉 Rocket Loader（Speed → Optimization → Content Optimization）**：
   - 關閉 **Rocket Loader**，避免干擾 React 前端腳本載入。

### 3.2 在 VPS 安裝憑證與設定 Nginx

存入 Cloudflare 源伺服器憑證：

```bash
mkdir -p /etc/ssl/cloudflare
nano /etc/ssl/cloudflare/cert.pem   # 貼上 Origin Certificate 並存檔
nano /etc/ssl/cloudflare/key.pem    # 貼上 Private Key 並存檔
chmod 600 /etc/ssl/cloudflare/key.pem
```

建立 Nginx 設定檔 `/etc/nginx/sites-available/driver-expense`（請將 `expense.yourdomain.com` 替換為你的網域）：

```nginx
server {
    listen 80;
    server_name expense.yourdomain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name expense.yourdomain.com;

    ssl_certificate     /etc/ssl/cloudflare/cert.pem;
    ssl_certificate_key /etc/ssl/cloudflare/key.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    # 必須放寬上傳限制（預設 1M 會導致多張憑證或 Excel 導入報 413 錯誤）
    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

啟用設定並重載 Nginx：

```bash
ln -s /etc/nginx/sites-available/driver-expense /etc/nginx/sites-enabled/
nginx -t
systemctl reload nginx
```

### 3.3 設定防火牆

只開放 SSH (`22`)、HTTP (`80`)、HTTPS (`443`)，**不要對外開放 `3001`**：

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```

*(若使用阿里雲／AWS／GCP，請同步在雲端控制台「安全組 / 防火牆」開放 80 與 443 埠。)*

---

## 4. 系統安全與上線前必做檢查

首次啟動伺服器且資料表為空時，系統會自動建立以下預設帳號：

| 身分 | 登入帳號 | 預設密碼 | 權限說明 |
| :--- | :--- | :--- | :--- |
| 超級管理員 (`ADMIN`) | `admin` | `admin123` | 全功能存取、後台帳號管理、系統規則切換、圖片清理 |
| 一般審核員 (`REVIEWER`) | `reviewer` | `reviewer123` | 司機管理、運單導入、報銷審批、報表導出 |
| 預設司機 (`DRIVER`) | `driver1` | `driver123` | 工號 `D001`（陳大文） |

**上線前請務必完成：**
1. 使用上述帳號登入後，立即前往「修改個人密碼」更換所有預設密碼（或停用不需要的預設司機）。
2. 確認 `.env` 中已設定自訂的 `JWT_SECRET`。
3. 確認管理後台「總覽儀表板」內的**「司機與運單號配對規則」**符合公司營運流程（預設為「選用模式／非必要」，可依需求由 `ADMIN` 切換）。

---

## 5. 程式碼更新指引（GitHub 同步）

`.gitignore` 已排除 `data/`（資料庫與上傳圖片）及 `.env*`，因此從 GitHub 更新程式碼時**不會覆蓋業務資料與環境設定**。

### 5.1 標準更新流程

```bash
cd /var/www/driver-expense

# 1. 更新前先執行一次熱備份
mkdir -p /var/backups/driver-expense
node --input-type=module -e "
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');
await db.backup('/var/backups/driver-expense/pre_update_$(date +%Y%m%d_%H%M%S).sqlite');
db.close();
"

# 2. 拉取最新程式碼
git pull origin main

# 3. 安裝依賴並重新編譯前端
npm install --legacy-peer-deps
npm run build

# 4. 重啟 PM2 並套用環境變數
pm2 restart driver-expense --update-env
pm2 logs driver-expense --lines 20 --nostream
```

### 5.2 若遇到 `git pull` 本地衝突（如曾手動改過 `server.ts`）

```bash
cd /var/www/driver-expense
git checkout -- server.ts
git pull origin main
npm install --legacy-peer-deps
npm run build
pm2 restart driver-expense --update-env
```

---

## 6. 資料備份與還原指南（支援 SQLite WAL 熱備份）

> **重要**：系統資料庫採用 SQLite **WAL 模式**，最新交易可能暫存於 `database.sqlite-wal`。**服務運行中切勿只用 `cp` 複製 `database.sqlite`**，請使用專案內建的 `better-sqlite3` `db.backup()` API 進行線上熱備份（不需停機，自動合併 WAL）。

### 需要備份的項目
- `/var/www/driver-expense/data/database.sqlite`（核心資料庫）
- `/var/www/driver-expense/data/uploads/`（司機上傳憑證圖片）
- `/var/www/driver-expense/.env`（Port 與 JWT 設定）

### 6.1 手動立即備份

```bash
cd /var/www/driver-expense
DATE=$(date +%Y%m%d_%H%M%S)
mkdir -p /var/backups/driver-expense

node --input-type=module -e "
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');
await db.backup('/var/backups/driver-expense/database_${DATE}.sqlite');
db.close();
"

tar -czf "/var/backups/driver-expense/uploads_and_env_${DATE}.tar.gz" ./data/uploads .env
ls -lh /var/backups/driver-expense/
```

### 6.2 設定每日凌晨 03:30 自動排程備份（保留 30 天）

系統內建圖片過期自動清理排程於每日凌晨 `03:00` 執行，建議將自動備份排在 **`03:30`**。

建立備份腳本 `/usr/local/bin/backup-driver-expense.sh`：

```bash
cat << 'EOF' > /usr/local/bin/backup-driver-expense.sh
#!/bin/bash
set -e

APP_DIR="/var/www/driver-expense"
BACKUP_DIR="/var/backups/driver-expense"
DATE=$(date +%Y%m%d_%H%M%S)

mkdir -p "$BACKUP_DIR"
cd "$APP_DIR"

TMP_DB="$BACKUP_DIR/database_${DATE}.sqlite"
node --input-type=module -e "
import Database from 'better-sqlite3';
const db = new Database('./data/database.sqlite');
await db.backup('${TMP_DB}');
db.close();
"

tar -czf "$BACKUP_DIR/full_backup_${DATE}.tar.gz" \
  -C "$BACKUP_DIR" "database_${DATE}.sqlite" \
  -C "$APP_DIR" "data/uploads" ".env"

rm -f "$TMP_DB"

# 自動刪除超過 30 天的舊備份檔
find "$BACKUP_DIR" -name "full_backup_*.tar.gz" -type f -mtime +30 -delete

echo "[$(date '+%F %T')] Backup completed: full_backup_${DATE}.tar.gz"
EOF

chmod +x /usr/local/bin/backup-driver-expense.sh
```

測試執行一次：

```bash
/usr/local/bin/backup-driver-expense.sh
ls -lh /var/backups/driver-expense/
```

加入 `crontab -e`：

```cron
30 3 * * * /usr/local/bin/backup-driver-expense.sh >> /var/log/driver-expense-backup.log 2>&1
```

### 6.3 異地備份（拉回個人電腦保存）

在你的本機電腦（macOS / Linux / Windows PowerShell）執行：

```bash
scp root@你的VPS_IP:/var/backups/driver-expense/full_backup_*.tar.gz ./
```

### 6.4 從備份檔案還原

```bash
# 1. 停止服務避免資料庫寫入衝突
pm2 stop driver-expense

# 2. 解壓目標備份檔
mkdir -p /tmp/restore_driver_expense
tar -xzf /var/backups/driver-expense/full_backup_YYYYMMDD_HHMMSS.tar.gz -C /tmp/restore_driver_expense

# 3. 清理舊資料庫及 WAL/SHM 檔並寫入備份
rm -f /var/www/driver-expense/data/database.sqlite*
cp /tmp/restore_driver_expense/database_*.sqlite /var/www/driver-expense/data/database.sqlite

rm -rf /var/www/driver-expense/data/uploads
cp -r /tmp/restore_driver_expense/data/uploads /var/www/driver-expense/data/uploads
cp /tmp/restore_driver_expense/.env /var/www/driver-expense/.env

# 4. 清除暫存並重啟服務
rm -rf /tmp/restore_driver_expense
pm2 start driver-expense
```

---

## 7. 日常維運與常見錯誤排查

| 現象 / 需求 | 排查方式 / 解決方法 |
| :--- | :--- |
| **查看即時運行日誌** | `pm2 logs driver-expense --lines 50` |
| **確認服務是否存活** | `pm2 status` 與 `curl http://127.0.0.1:3001/api/health` |
| **`EADDRINUSE: address already in use 0.0.0.0:3000`** | `.env` 或 `ecosystem.config.cjs` 未正確載入新埠號；請確認 `PORT=3001` 後執行 `pm2 delete driver-expense && pm2 start ecosystem.config.cjs && pm2 save` |
| **`npm ci` 失敗 (`EUSAGE`)** | 改用 `npm install --legacy-peer-deps` |
| **`npm install` 失敗 (`ERESOLVE`)** | 加上 `--legacy-peer-deps` 參數安裝 |
| **上傳多張收據或 Excel 時出現 `413` 錯誤** | 檢查 Nginx 是否已加入 `client_max_body_size 10M;` 並重載 `systemctl reload nginx` |
| **手機端按「掃描條碼」無法開啟鏡頭** | 確認網域已透過 HTTPS 存取（Cloudflare 須開啟 `Full (Strict)` + `Always Use HTTPS`），瀏覽器才允許呼叫鏡頭 |
| **憑證圖片保留期限** | 預設 `IMAGE_RETENTION_DAYS=365`（每日凌晨 `03:00` 清理過期圖片實體檔，保留所有金額與審批文字紀錄）；調整天數後需重啟 PM2 |

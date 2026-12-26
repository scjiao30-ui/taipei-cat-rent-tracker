# 台北貓咪租屋處｜互動收租儀表板

這是一個零外部相依、可直接在瀏覽器離線運作或部署到 **GitHub Pages** 的靜態收租管理網頁。
公開版本預設使用**匿名範例資料（`範例展示模式`）**。本機模式將帳本儲存在瀏覽器。選擇登入雲端模式並儲存後，帳本存入具帳號權限的 Supabase 資料庫。真實帳本不進 GitHub。

## 啟用雲端帳本

1. 在指定的 Supabase 專案執行 `supabase/cloud-ledger.sql`，並從 Authentication 建立及確認房東帳號和各個獲授權的查看帳號。透過 SQL Editor 將各帳號的 Auth User UID 加入 `rent_tracker_access`，房東使用 `owner`，查看者使用 `viewer`。房東只允許一位。
2. 在 `js/cloud-config.js` 填入專案 URL 與 public publishable key，再部署 GitHub Pages。
3. 房東從已有私人帳本的瀏覽器登入，在首次讀取沒有雲端帳本時，核對歷史紀錄並按「儲存到雲端」。也可以先匯入可信的原始 JSON 備份。查看者以自己帳號登入後，可按「讀取最新帳本」取得最近一次已儲存的版本。

---

## 目錄

1. [本機使用與匯入私人備份](#1-本機使用與匯入私人備份)
2. [為什麼 `private-data/` 會被 `.gitignore` 排除？](#2-為什麼-private-data-會被-gitignore-排除)
3. [建立 GitHub Repository 並上傳程式碼](#3-建立-github-repository-並上傳程式碼)
4. [啟用 GitHub Pages 免費代管網頁](#4-啟用-github-pages-免費代管網頁)
5. [如何看懂 GitHub Actions 自動檢查與除錯](#5-如何看懂-github-actions-自動檢查與除錯)
6. [本機開發與測試指令](#6-本機開發與測試指令)

---

## 1. 本機使用與匯入私人備份

由於現代瀏覽器安全性限制（ES Modules `import` 需透過 HTTP 協定載入），請勿直接雙擊 `index.html` 開啟，請改用本機靜態伺服器：

### 啟動本機網頁

在 `rent-tracker` 資料夾開啟終端機（PowerShell 或 Terminal），執行以下任一指令：

```powershell
# 方法 A：使用 Python 內建伺服器
python -m http.server 8080
```

接著用瀏覽器打開：`http://localhost:8080`

> 打開後，上方模式徽章會顯示 **`範例展示模式`**，您可以先自由試算電費、切換圖表、測試複製簡訊。

### 匯入真實歷史帳本（僅存於您的瀏覽器）

1. 點擊網頁右上方的 **`匯入 JSON 備份`** 按鈕。
2. 選擇您電腦上的私人備份檔：
   `private-data/taipei-cat-rent-backup.json`
3. 匯入成功後：
   - 模式徽章會切換為 **`私人帳本模式`**。
   - 系統會自動載入您的 4 間房間設定與完整歷史收租紀錄。
   - 所有資料只寫入**這台電腦這個瀏覽器的 `localStorage`**，不會傳送到任何外部伺服器。
4. 平時每個月結算後，建議點一次 **`匯出 JSON 備份`** 下載最新檔案保存到自己的雲端硬碟或本機安全資料夾（例如 `private-data/`），以防清除瀏覽器快取時遺失紀錄。

---

## 2. 為什麼 `private-data/` 會被 `.gitignore` 排除？

`rent-tracker/.gitignore` 已明確設定忽略以下檔案與資料夾：

```gitignore
private-data/
.DS_Store
Thumbs.db
*.log
node_modules/
_site/
```

這樣設計的原因是：
- **保護房客隱私**：`private-data/taipei-cat-rent-backup.json` 內含真實房客稱呼、電錶度數、租金與多年帳本紀錄，一旦放上公開的 GitHub Repository 就會讓任何人看到。
- **公私分離架構**：公開程式碼只保留計算公式、介面與匿名範例資料；真實帳本永遠留在本機 `private-data/` 與瀏覽器 `localStorage` 中。
- **多重防護**：除了 `.gitignore` 之外，專案內建的 `scripts/check-site.mjs` 與 GitHub Actions 部署腳本也會再次確認不把 `private-data/` 打包到網站中。

---

## 3. 建立 GitHub Repository 並上傳程式碼

### 步驟 A：在 GitHub 建立新的 Repository

1. 登入 [GitHub](https://github.com/)，點擊右上角的 **`+`** → **`New repository`**。
2. 輸入 Repository 名稱（例如 `taipei-cat-rent-tracker`）。
3. 可選擇 **Public**（免費使用 GitHub Pages 最方便）或 **Private**。
4. **不要**勾選自動建立 `README` 或 `.gitignore`（因為 `rent-tracker` 資料夾內已經準備好了），直接點擊 **`Create repository`**。

### 步驟 B：上傳 `rent-tracker` 內容（二選一）

> **重要提醒：無論使用哪種方式，絕對不要手動把 `private-data/` 資料夾上傳到 GitHub！**

#### 方式 1：使用 `git` 指令（推薦，`.gitignore` 會自動擋掉私人資料）

在 `rent-tracker` 資料夾開啟終端機並依序執行：

```bash
git init
git branch -M main
git status
```

> **檢查 `git status` 輸出**：確認清單中**沒有**出現 `private-data/` 或 `taipei-cat-rent-backup.json`，才繼續執行下一步：

```bash
git add .
git commit -m "feat: initialize rent tracker dashboard"
git remote add origin https://github.com/<你的帳號>/<你的Repository名稱>.git
git push -u origin main
```

#### 方式 2：使用 GitHub 網頁介面上傳（免裝 Git 指令）

1. 進入剛建好的 GitHub Repository 頁面，點擊 **`uploading an existing file`**。
2. 在檔案總管打開 `rent-tracker` 資料夾。
3. **只選取以下公開檔案與資料夾**拖曳到網頁上傳（**切勿拖曳 `private-data` 資料夾**）：
   - `index.html`
   - `style.css`
   - `README.md`
   - `.gitignore`
   - `js/`
   - `tests/`
   - `scripts/`
   - `.github/`（注意：Windows 拖曳時若看不到隱藏資料夾 `.github` 與 `.gitignore`，請先在檔案總管「檢視 → 顯示 → 隱藏的項目」打勾）
4. 在下方填寫 Commit 訊息（例如 `Initial upload`），點擊 **`Commit changes`**。

---

## 4. 啟用 GitHub Pages 免費代管網頁

上傳完成後，只需設定一次即可自動發布網站：

1. 進入您的 GitHub Repository 頁面，點擊上方的 **`Settings`**。
2. 在左側選單點擊 **`Pages`**。
3. 在 **Build and deployment** 區塊中，將 **Source** 從 `Deploy from a branch` 改為 **`GitHub Actions`**。
4. 回到上方的 **`Actions`** 分頁，等待 `CI Check & Deploy to GitHub Pages` 工作流程跑完並出現綠色勾勾（`✓`）。
5. 完成後回到 **`Settings` → `Pages`**，畫面上方就會出現您的專屬網址（例如 `https://<你的帳號>.github.io/<Repository名稱>/`）。
6. 打開網址後（在手機或電腦都可以），同樣使用 **`匯入 JSON 備份`** 把您自己保存的備份檔匯入該裝置的瀏覽器即可使用。

---

## 5. 如何看懂 GitHub Actions 自動檢查與除錯

每次您推送程式碼到 `main` 分支或建立 Pull Request 時，`.github/workflows/ci-deploy.yml` 都會自動執行兩個階段：

1. **`check`（自動化檢查）**：
   - 使用 Node.js 24 執行 `node --test tests/calculator.test.mjs`（驗證電費、總額、簡訊模板、月底結轉、錯誤輸入攔截）。
   - 執行 `node scripts/check-site.mjs`（檢查全部 JS 語法、HTML 引用檔案是否遺失、以及公開檔案是否誤含私人資料關鍵字）。
2. **`deploy`（自動部署）**：
   - **只有**在 `check` 全部通過、且事件為推送到 `main` 時才會執行，並刻意排除 `private-data`、`tests`、`scripts` 後部署到 GitHub Pages。

### 如果在 `Actions` 分頁看到紅色叉叉（`✗`）怎麼辦？

點擊失敗的工作流程名稱 → 點開紅色叉叉的步驟查看錯誤訊息：

| 失敗步驟 | 常見原因 | 解決方式 |
| :--- | :--- | :--- |
| `Run unit tests` | 修改計算公式或簡訊格式後與規格不符 | 在本機執行 `node --test tests/calculator.test.mjs`，依據失敗的測試項目修正 `js/calculator.js` 或 `js/storage.js`。 |
| `Run site syntax, link, and privacy checks` — **Syntax error** | JS 檔案少括號、多逗號或語法錯誤 | 在本機執行 `node scripts/check-site.mjs`，依顯示的檔名與行號修正語法。 |
| `Run site syntax, link, and privacy checks` — **missing file** | `index.html` 中的 `href` 或 `src` 指向不存在的檔案 | 確認路徑拼字正確且對應檔案已上傳到 GitHub。 |
| `Run site syntax, link, and privacy checks` — **Privacy guard violation** | 公開檔案中誤寫入真實房客稱呼、房名或敏感電錶度數 | 立即移除公開檔案中的敏感資料並改用匿名範例，確認本機執行 `node scripts/check-site.mjs` 通過後再推送。 |

---

## 6. 本機開發與測試指令

需要 Node.js 24（不需安裝任何 `npm` 套件）：

```bash
# 執行自動化單元測試
node --test tests/calculator.test.mjs

# 執行語法、斷鏈與隱私防護檢查
node scripts/check-site.mjs
```

# 專案交接（`ninety-nine`）

## 目標與使用情境
- 撲克牌類家族第 18 款作品「九九 (`ninety-nine`)」：2～6 人聚會生存牌遊戲（預設 4 人），支援台灣主流規則、歐美經典流派、台灣瘋狂 7 換牌版，涵蓋單機對電腦、同機傳玩（防偷窺遮罩）、線上零信任 P2P（4 碼房號＋QR＋最多 8 人唯讀觀戰）。
- 純休閒免費娛樂定性（零真錢、零賭博）。

## 使用者已確認的偏好、專案例外及原因
- 依使用者指令採「GitHub 建倉冷卻策略」：本次已完成全部程式實作、6 道品質驗收與**本機 Git 初始提交**，**暫不執行 `gh repo create`**。
- 嚴格對齊 `POKER-GAME-SPEC.md` 10 項憲法核對清單，無省略任何母版功能。

## 檔案分工、資料保存、版本與快取機制
- 核心引擎：`ninetynine-core.js`（純確定性狀態機、2–6P、變體、重洗、`NINETYNINE-RECORD v1`、10 題殘局、嚴格 `makeVisibleState` 視野隔離）。
- AI 與評估：`ninetynine-ai.js`（Lv.1–Lv.6、超幾何爆點機率、零配置 CRN 模擬、`evaluatePosition`）。
- 家族四件套：`poker-cards.js`、`mental-poker.js`（257-bit $Q_p$ SRA Mode A + Mode B 逐張解密 + 棄牌重洗 SRA）、`p2p-net.js`（獨立前綴 `taione-n99-`、離線單檔排除）、`qr.js`。
- 介面與語系：`index.html`、`style.css`、`app.js`、`locales.js`（18 語系，266 鍵）。
- 儲存鍵：`ninety-nine:state:v1`（`schemaVersion: 1`，單機 `soloScores` 與多人 `multiScores` 分離，讀寫皆包 `try/catch`）。
- 版本與快取：`version.js`（`v002`）、`sw.js`（隔離瀏覽器自動更新與手動安裝版）、`offline.html`（排除 `site.js`/`download.js`/`versions.js`/`p2p-net.js`，保留 R042 `moreApps` 與許願箱連結白名單）。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/offline.mjs` 產生 `offline.html`，已通過 `verify.mjs` 與實機 `file://` 煙霧測試。
- 授權：MIT License © 2026 TaiOne；圖示由 `tools/gen-icons.mjs` 程序化生成，零外部圖片或 CDN。

## 本次更新的通用偏好與範本同步狀態
- 已完整納入 R042 純文字 `v001 by TaiOne` 署名、`moreApps` 連結、全站統一意見許願箱連結（`https://peterkuo.github.io/webApps/feedback/?app=ninety-nine&v=v001&lang=...`）與離線白名單、`<details id="versions">` 包入 `<!-- web:install -->`、零 `location.reload`（一律 `location.replace(location.href)`）。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **尚未登記**（冷卻期暫緩建倉推送；待冷卻期結束由總控窗口統一補建倉、推送並同步 `webApps`）。

## 本機預覽、測試、建置及發布指令
```powershell
Set-Location C:\projects\webApp\ninety-nine
node tools/gen-icons.mjs
node tools/offline.mjs
node --test tools/verify.mjs
node C:\projects\webApp\webapp-kit\tools\stability-lint.mjs ninety-nine
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs --deals 150
node tools/test-mutation.mjs
node tools/test-crypto-p2p.mjs
node tools/test-e2e-edge.mjs
node tools/preview.mjs 4173
```

## 一鍵補發布指令（冷卻期結束後執行）
```powershell
# 1. 建立公開 GitHub Repo 並推送 main
Set-Location C:\projects\webApp\ninety-nine
gh repo create peterkuo/ninety-nine --public --source=. --remote=origin --push
gh repo edit peterkuo/ninety-nine --description "Classic 2-6 player Ninety-Nine survival card game with Taiwan & Western rules, Lv.1-6 CRN AI, key-card tracker, puzzles, and zero-trust Mental Poker P2P." --homepage "https://peterkuo.github.io/ninety-nine/"

# 2. 啟用 GitHub Pages (main root)
gh api -X POST repos/peterkuo/ninety-nine/pages -f "source[branch]=main" -f "source[path]=/"

# 3. 登記 Local 測試清單並同步公開目錄 webApps
Set-Location C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add ninety-nine "九九撲克"
node tools/publish-app.mjs ninety-nine --sync --queue
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 目標儲存庫：`peterkuo/ninety-nine`（**待建倉**）
- 本機分支：`main`（初始提交完成，工作區乾淨）
- 正式網址（待發布）：`https://peterkuo.github.io/ninety-nine/`

## 已測項目與結果、實機待測項目
- 詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)（靜態檢查 0/0、`verify.mjs` 16/16、Gate 1–6 全數 PASS）。
- **2026-12-26 七點式穩定性 QA 審查＋千局壓測**：
  - 最小局部 Diff 修復 `ninetynine-core.js`、`ninetynine-ai.js`、`p2p-net.js`、`app.js`（共修復 14 項缺陷：冪等 `reqId`／單調 `seq`／`controllerEpoch` 置於終局判斷前、`importRecord` 與座位 `Number.isInteger` 驗證、`makeVisibleState` 別名 `sanitizeStateForPlayer` 與攜帶 `seq`/`controllerEpoch`、CRN `Int8Array(8)` 補牌邊界防護、`p2p-net.js` 無全域 `MentalPoker` 觀戰者黑名單、`app.js` 集中式 `cleanupP2P()` 與 `resetRemoteSeatsToAi()`、房主 `hostDecryptNextDraw` 預檢防消耗牌庫＋不就地突變＋私牌改 `sendTo` 不對外廣播、客端 `(roundNo, seq)` 亂序丟棄與連點鎖、Undo/Redo 遞增 `seq`/`controllerEpoch`、觀戰者偽造 `undo_reply` 防護、重連計時器清除、`aiControllerEpoch` 防幽靈回合、`renderEval` 防偷窺遮罩與 `roundScored` 防重複計分）。
  - 新增 `tools/state-test.mjs`（串接 `webapp-kit/tools/shared-invariants.mjs`）：`node --expose-gc tools/state-test.mjs` 與 `node tools/state-test.mjs` 皆驗收通過（1,000 games, 0 errors；無強制 GC 時單次字串峰值約 68.7MB 故設 `maxHeapGrowthMB: 120`，`--expose-gc` 實證低於 50MB 無持續爬升）。
  - 重建 `offline.html` 並通過 `verify.mjs`（16/16）、`stability-lint.mjs`（0/0）、`test-differential.mjs`（2,400 局）、`test-properties.mjs`、`test-mutation.mjs`（12/12 KILLED）與 `test-crypto-p2p.mjs`。
  - `[KNOWN_BUGS_CANDIDATE]` P2P 房主必須先唯讀預檢動作合法性再執行 Mode B 逐張解密／重洗（防非法動作消耗牌庫或就地突變），且補進玩家私手的牌嚴禁以 `scope: 'public'` 廣播明文，須僅 `sendTo` 該座位持有者。
- **2026-12-26 `v002` 依 `docs/REVIEW.md` Top 3 與關鍵 Bug 全量修繕**：
  - **手機底部三排收斂為兩排（≥44px 熱區）＋主按鈕焦點＋防誤觸**：修正 `.table-felt .act-btn.primary` 為深松綠白字（`#38574a`）；改為再點已選牌即取消選取（支援雙擊直接出牌與點牌桌空白處取消，移除冗餘 `#clearSelBtn`）；將 `#sortBtn` 移至 `#seatSelf` 右側膠囊；手機版將 `.hand-actions` 與 `.mobile-quick-bar` 合併成單排 `.action-dock`（共兩排含 `.mobile-tabs`，全部按鈕 `min-height: 44px`），並為桌機 `↺ 新一局` 與 `歸零` 加上 3.5 秒兩段確認（R099）＋ Top Layer Toast（R098）。
  - **修復 P2P 牌譜 `"??"` 損毀、悔棋抽牌索引與誠實化文案**：`ninetynine-core.js` 新增 `canExportRecord()` 並於 `exportRecord()` 攔截含未公開／封存暗牌狀態，避免輸出 `"??"` 導致還原炸裂；`app.js` 於 P2P 模式封鎖匯出並提示僅可貼上單機牌譜；`commitAction`/`applyUndoStep`/`handleRedo` 同步保存並回溯 `p2pActiveDrawSession.plan.stockCursor` 與 `p2pDrawLookup`；移除未使用的 `mp_card_key` 孤兒封包；`Create Room`/`Join`/`Spectate` 成功後自動關閉 `#modeDialog`；全面將 18 語系與 `README.md` 的「零信任」／「Clamp to 0」／「Handover Keys」改為誠實白話描述。
  - **殘局曝光、重試與戰報分享＋資訊減法＋快捷鍵**：`#modeDialog` 新增顯眼「10 道經典殘局」入口、`#puzzleBanner` 補齊「重試本題」與「下一題」、`#resultShareBtn` 預填勝出回合戰績文案；84 格 52 張記牌矩陣改為預設收合之 `<details>`、移除 `#helpDialog` 重複外觀設定並新增手牌角標開關；補齊桌面快捷鍵（`1–5`、`Enter`、`Z`、`H`、`Esc`）。
  - 驗收：`node tools/offline.mjs` 重建 `offline.html`，通過 `verify.mjs`（16/16）、`stability-lint.mjs`（0/0）、`test-properties.mjs`、`test-crypto-p2p.mjs`、`test-e2e-edge.mjs`（雙視窗／6P／雙分頁 P2P／ar-rtl／de／offline 全 0px 溢位 0 錯誤）、`stability-smoke.mjs`（5/5）與 `state-test.mjs`（1,000 局）。
- **2026-12-27 版面與互動規範對齊（`POKER-GAME-SPEC.md` 5 項修訂）**：
  - **桌機 `>= 960px` 左側 100% 滿屏大牌桌**：採 CSS Grid ＋ `.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方，左側 `.pane-table` 跨 `grid-row: 1 / 3` 滿屏展開，中央表盤、牌堆與手牌改以 `clamp(..., min(...vw, ...vh), ...)` 依可用寬高自適應放大（0px 溢出）。
  - **座位方位一致性（18 語系 `southYou`）**：`locales.js` 18 語系補齊 `southYou`（如 `南家（你）` / `South (You)`），`solo` 模式於牌桌、計分板、對局紀錄與結算明細一致對齊西／北／東；`local`/`p2p` 統一顯示「玩家 N」避免客端誤標房主為「你」；計分板名稱加 `title` 提示。
  - **指標隔離與按鈕真實互動**：裝飾層（`.eff-pip`、`.pcard-svg`、`.stock-back`、`.stock-count`、`.empty-card-slot`、偽元素）補上 `pointer-events: none`；評估狀態膠囊 `#evalStatusTag` 由 `<span>` 改為可點擊切換的 `<button>`（同步 `aria-pressed` 與 `disabled`）；結算彈窗 `#roundResult` 補齊右上角低調 `×` 關閉鈕（`#resultCloseBtn`，支援 RTL 與「查看結算」重開）。
  - **驗證**：重建 `offline.html` 並更新 `tools/test-e2e-edge.mjs` 斷言桌機頂對齊與滿屏尺寸、手牌座標 hit-test、`南家（你）`、`#evalStatusTag` 切換與 `#resultCloseBtn` 關閉／重開。
- 待實機：iPhone Safari PWA 安裝版、Android Chrome 雙機跨網 WebRTC 實連與 90 秒重連視窗。

## Wave 2 撲克家族對齊紀錄（`v004`，2026-12-27）
- **P2P 連線大廳標題**：`#p2pLobbyBox` 補上「連線大廳」標題（18 語系），單機首屏維持純淨，保留既有 Mental Poker SRA 加密洗牌與驗牌流程。
- **`R163` 綠絨桌校準護眼主題**：於「？」外觀偏好新增 6 組校準色票＋自訂調色盤（對比度 ≥ 7:1），深色模式下右側 52 張關鍵記牌矩陣／已出牌 token／計分板／評估／彈窗全面 token 化（紅心／方塊提亮、黑桃／梅花跟隨 `--ink`），偏好持久化至 `ninety-nine:state:v1`。
- **桌機側欄調寬＋容器響應縮放**：新增 `#paneResizer`（`300px`～`min(640px, 50vw)`、雙擊還原 `344px`、鍵盤微調、記憶寬度）；`.pane-side` 啟用 `container-type: inline-size`＋`@container side` 縮放。
- **R095 / R100 / R168 / R105 / R154 / R115**：`t(key)` 改安全 fallback；`#language` 移入「？」頂端；`#helpDialog` 調整為第一個 `<dialog>`（`stability-lint` 0/0）；`[hidden] !important` 限縮 `@media screen`；`#appToast` 預設隱藏並錨定頂部安全區；`.room-input` 補 `flex-shrink: 0`；`test-e2e-edge.mjs` 補 `--disable-extensions`、CDP `setDownloadBehavior: deny` 與 R100/R163/R168/側欄/連線大廳斷言。

## 已知限制與下一步
- 次要 15 語系目前核心介面／按鈕／更新／署名皆已翻譯，部分較長規則說明段落與題庫標題先以英文備援，待轉正前補齊在地化長文。
- 冷卻期結束後依上方「一鍵補發布指令」完成建倉、啟用 Pages 與 `webApps` 同步，並執行 `node tools/smoke.mjs --url https://peterkuo.github.io/ninety-nine/` 驗收正式站。

## 2026-12-29 · wave1 NINETY-NINE-P1-001

單人前進至歷史末端才交回既有 scheduleAIIfNeeded 判斷下一手。保留中途回看，不改叫牌、出牌、棋力、同機或連線規則。 Chrome 桌機及手機尺寸離線檔、專案測試 16 項通過，靜態檢查無新增錯誤或警告。v005 僅本機預覽，未提交、未發布。

## 2026-12-29 · wave5 NINETY-NINE-P2-001

已修正「手機理牌鍵近乎白字白底」。Chrome 本機與離線版回測及專案驗證 16 項通過，靜態檢查無新增項目。v005 僅本機預覽，未提交、未發布。

## T5 靜態回測 · v005

已處理 clipboard-missing-execcommand、moreapps-id-nonstandard。Chrome 網頁與離線版、專案測試 16 項及 strict 通過。沿用本機候選，未提交、未發布。

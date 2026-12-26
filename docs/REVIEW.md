# 產品評審團審查意見：`ninety-nine`

> 修繕進度：已於 v002 完成 Top 3 與關鍵 Bug 修繕
> 審閱日期：2026-12-26｜審閱模式：多觀點產品評審團（唯讀審閱，未修改任何程式碼）
> 綜合評分：**78 / 100**（🟡 75-89 堪用待打磨）｜美學 82 · 介面合理性 74 · 極簡 73 · 傳播 78 · 護城河 84
> 一句總評：底層 AI 與規則引擎達精品級，但手機底部三層 12 顆按鈕過擠、P2P 牌譜匯出損毀且「零信任發牌」實為房主單機代算，打磨介面與修實這些落差後即可直衝 90+。

---

## 1. 一句總評與五維短評

> **一句總評**：底層引擎與 AI 校準是精品級（L1–L6 嚴格單調、L6 P95 僅 5.19ms、6 道驗收全綠），但被「手機底部三層 12 顆按鈕疊羅漢」、「P2P 偽去中心化 Mental Poker＋存檔炸裂」和「滿臉工程師術語」拖回 78 分。

| 評審維度 | 分數 | 一句短評 |
| --- | :---: | --- |
| 🎨 **美學與視覺氣質** | **82** | 無印紙感配色、純 SVG 牌面與 `0 → 99` 漸變圓環表盤極具質感，但手牌角標過多且桌面上「出牌」主按鈕缺乏強調色對比。 |
| 🖐️ **互動流程與介面合理性** | **74** | 雙選牌停用邊界提示很貼心，但手機底部三排 12 顆按鈕過擠（且低於 44px）、單選牌二次點擊直接出牌易誤觸、P2P 開房彈窗流卡頓。 |
| ✂️ **KISS 與 80/20 極簡度** | **73** | 主頁右側常駐 84 格 52 張記牌矩陣＋手牌角標造成資訊過載；設定面板塞了過多工程與加密黑話，外觀設定在兩處重複出現。 |
| 🚀 **傳播與病毒分享力** | **78** | 獨立 QR `<svg>` 分享、帶規則參數網址與 10 道殘局深連結很完整，但結算分享缺乏戰績文案卡，且 P2P 牌譜匯出會損毀無法還原。 |
| 🎯 **差異化護城河** | **84** | 台灣＋歐美＋7 換牌雙流派、CRN 蒙地卡羅 AI 與 10 道殘局同業罕見；唯「零信任 P2P」實為房主端單機代算，未真正在線上分散交換金鑰。 |

---

## 2. 七問直擊

### 1) 賣點是什麼？
- **核心賣點**：台灣人過年／聚會最熟的「九九」功能牌生存戰，整合「零配置 5ms 人類天花板 AI＋即時 `◎ 評估` 勝率提示＋52 張關鍵保命牌追蹤＋10 道殘局題庫＋4 碼房號親友連線」。
- **誰最受益**：
  1. 想在通勤或獨處時練「算剩幾張 K／♠A／防爆保盾」的單機玩家；
  2. 想快速和親友用手機免註冊開 2～6 人房（或同機傳玩）的聚會族群；
  3. 想直接用台灣主流（`♠A=0, 5=指定, Q=±20`）或切換歐美規則（`A=+1/+11, 9=Pass`）的跨區玩家。
- **模糊之處**：首屏未突顯「10 道經典殘局」與「台灣 vs 歐美規則差異」這兩個最吸睛的差異化亮點（題庫被藏進右側 `Record` 分頁的角落）。

### 2) 功能有達到宣稱嗎？（功能核實）
逐條核對 `README.md`、`docs/HANDOFF.md` 與實際 JS（`app.js`、`ninetynine-core.js`、`ninetynine-ai.js`、`p2p-net.js`、`mental-poker.js`）：

- **已扎實達標的部分**：
  - **規則引擎與 52 張守恆**：台灣／歐美／7 換牌變體、2–6 人動態座位、1/3 命、`clamp/block` 歸零策略、爆點原子化（`{ type: 'bust' }`）皆為確定性純函式實作；`makeVisibleState` 嚴格隔離暗牌與牌庫順序。
  - **Lv.1–6 AI 與 `◎ Eval`**：確實依賴 `makeVisibleState` 與超幾何爆點機率，L5/L6 採零配置 `Int8Array` CRN 模擬，`AUDIT_REPORT.md` 實測 L1→L6 1,500 局嚴格單調遞增且 L6 P95 僅 `5.19ms`。
  - **雙選邊界教學設計**：`renderActionChoiceBar()` 在 99 點出 `10` 或 `Q` 時，刻意保留停用的 `+10 → 109` 讓新手看懂規則邊界，實測對減少困惑有效。
- **未完全達標／實測抓到的真實漏洞（必修）**：
  1. **「Zero-Trust Mental Poker (SRA) 線上加密」名不副實且有孤兒廣播**：
     - `app.js` L422–427 在 `startNewRound()` 內由 **Host 單機**呼叫 `MP.runFullProtocol(pids)` 一次算完所有人的金鑰與起手牌，並透過 `broadcastP2PDeal()` 直接以**明文** `hand` 傳給各 Peer！Host 記憶體內仍握有全員暗牌與整副牌庫密碼，並非跨裝置分散式多方 SRA 交換（屬於單機模擬加密發牌 + 賽後完整性驗證，不該對外宣稱「房主也看不到」的 Zero-Trust）。
     - `hostDecryptNextDraw()` 廣播的 `{ type: 'mp_card_key', scope: 'public', ... }`（`app.js` L483）在客端 `handleP2PMessage()`（L1732–1778）**完全沒有對應處理分支**，屬於無效孤兒封包。
  2. **P2P 模式匯出牌譜 (`#ioBtn`) 必壞**：
     - Host 在 P2P 開局將 `drawPile` 填為負數佔位符 `[-1, -2, ...]`（`app.js` L427）；`exportRecord()` 呼叫 `PC.cardCode(-1)` 寫出整排 `"??"`。重新匯入時 `importRecord()` 呼叫 `PC.parseCard('??')` 直接拋出 `Invalid card code: ??` 炸裂！Guest 端甚至沒有 `initialSnap`，匯出後更是完全無法重播。
  3. **P2P 棄牌重洗與悔棋狀態不同步**：
     - `commitAction()`（L494–498）在呼叫 `Core.applyAction()` 前先改寫 `gameState.discardPile = []` 與 `reshuffleCount++`，且因傳入 `forcedDraw`，`history` 的 `reshuffled` 永遠為 `false`，導致 P2P 重洗不跳提示也不記日誌。
     - `applyUndoStep()` 沒有回溯 `p2pActiveDrawSession` 與 `p2pDrawLookup` 的抽牌索引，P2P 悔棋後再抽牌會與牌庫脫節。

### 3) 操作方式、任務流程與介面配置合理且最佳化了嗎？
檢視端到端主流程「打開 → 選牌／出牌 → 看結果 → 分享／重來」：
- **打開 → 首局可玩（優）**：無登入牆、無教學遮罩，首屏 1 秒即可開打 4 人台灣九九。
- **選牌／出牌手感（有 2 個隱藏卡點）**：
  - **二連擊直接出牌無法反悔**：在 `renderHand()`，`selectedCard === id && opts.length === 1` 點第二次同一張牌會直接打出；若不小心點到不該出的 1 選項數字牌，再點一次想取消選取反而變成出牌，必須伸手去按 `#clearSelBtn`。
  - **主強調按鈕辨識度低**：`.table-felt .act-btn.primary`（`#primaryActionBtn` 出牌鍵）背景是 `#f4f1e8`，而旁邊 `Hint`、`Sort`、`Clear` 是 `rgba(251, 249, 244, 0.92)`，視覺上四顆幾乎同色同權重，第一眼找不到唯一焦點。
- **手機單手拇指熱區（嚴重擁擠）**：
  - `390×844` 下方一次疊了 **3 排共 12 顆按鈕**：`.hand-actions`（4 顆）＋ `.mobile-quick-bar`（`↶ Undo / ◎ Eval / ↺ New / ☰ Mode` 4 顆，高度僅 `36px` 低於 44px 標準）＋ `.mobile-tabs`（`Table / Tracker / Record / Eval` 4 顆）。
  - **危險鍵零防護且緊鄰高頻鍵**：`#mNewBtn`（`↺ New`）緊挨著 `#mUndoBtn` 與 `#mEvalBtn`，且 `startNewRound()` 會直接清空 `undoStack = []`、`redoStack = []`，沒有任何確認也沒辦法靠悔棋救回誤按重開的殘局！計分板 `#resetScoreBtn` 亦同。
- **模式設定與 P2P 開房流（斷鏈）**：
  - `#modeDialog` 裡按 `Create Room` / `Join` 會在背景立刻開局並蓋掉牌桌，但彈窗**不會自動關閉**；使用者直覺去按右下角的 `Apply & Start`（`#applyModeBtn`），結果觸發第二次 `startNewRound({ resetRound: true })` 把剛開的房間重洗掉。
- **殘局與桌面鍵盤流**：
  - 進入殘局模式後，`#puzzleBanner` 只有 `Hint` 沒有 `Retry Puzzle`（重試本題）；按 `↺ New` 會直接跳離題庫變成一般隨機局。
  - 桌面版幾乎沒有鍵盤快捷流（`app.js` 僅監聽 `?`），沒有數字鍵 `1–5` 選牌、`Enter` 出牌、`Z` 悔棋。

### 4) KISS 了嗎？最簡了嗎？
- **未達最簡，80/20 克制不足**：
  1. **控件總數偏高**：靜態 62 按鈕＋11 `<select>`，開 6 人局時 `#seatConfigBox` 還會動態長出 **12 顆 `<select>`**。
  2. **記牌面板過重**：主畫面的右側欄（桌機預設第一眼就是 `Tracker`）同時塞了 `actionRemainBar` 藥丸列、4 色圖例、84 格 `4×13` 矩陣與 `Cards Played by Seat` 分座出牌列表；同時左下角每張手牌又貼了 `.eff-pip`、`.key-glow` 黃點與 `.hinted` 綠條。對休閒聚會玩家而言，視覺壓力過大。
  3. **工程師黑話外露**：
     - P2P 區塊寫 `Zero-trust Mental Poker (SRA) deal + progressive draw pile + post-round proof`（一般玩家根本不知道什麼是 SRA / progressive draw）。
     - 離開房間鈕寫 `Leave (Handover Keys to AI)`（「交棒金鑰」是密碼學口吻，玩家只聽得懂「離桌並由 AI 代打」）。
     - 規則選項寫 `Clamp to 0`（工程師詞彙 `clamp`，玩家說「停在 0（不倒扣）」）。
  4. **設定重複**：`Table felt` 與 `4-Color suits` 在 `#modeDialog` 和 `#helpDialog` 出現兩次；「複製牌譜」在 `#ioDialog` 和 `#shareDialog` 出現兩次。

### 5) 有更好的做法嗎？
1. **手機端三排變兩排＋合併動作列**：把「整理（Sort）」做成 `#seatSelf` 右側的小圖示切換，把 `清除（Clear）` 改為「再點一次已選牌即取消選取（或點牌桌空白處取消）」，直接省下 2 顆按鈕，讓 `.hand-actions` 只剩核心 2 顆（大顆深綠主按鈕 `出牌` ＋ `提示`），並將高頻 `↶ 悔棋`／`◎ 評估` 放回 ≥44px 的標準操作列，把 `↺ 重開` 收進防誤觸確認或 `☰ 模式`。
2. **將「52 張完整矩陣」收斂為「關鍵盾牌計數＋可展開詳情」**：首屏 80% 玩家真正盯的只有「場上還剩幾張 `♠A / K / Q / J / 10 / 5 / 4`」，預設只顯示精簡的關鍵牌剩餘膠囊列＋各家出牌摘要，將 84 格 `4×13` 全矩陣做成可收合展開區塊（或單純收在進階追蹤），牌桌呼吸感會瞬間提升。
3. **誠實化 P2P 加密定位或補齊真多方交換**：若短時間不打算實作 WebRTC 多輪交錯加解密（Commutative Key Exchange over DC），應誠實改稱為「SRA 加密牌堆＋賽後防篡改驗證（房主託管房間）」，並移除未使用的 `mp_card_key` 廣播與修復 P2P 牌譜匯出 `"??"` 問題。

---

## 3. 六大評審犀利點評

- **🎨 美學與視覺總監**：無印松綠牌桌與純幾何 `J/Q/K` SVG 牌面非常耐看，但手牌角標（`.eff-pip`＋黃點＋綠底線）把卡片穿成聖誕樹，而且桌面上的主「出牌」鈕竟然跟「Clear」一樣是淺米色，請把主按鈕還給深松綠（`#38574a`）建立唯一視覺焦點。
- **🖐️ 互動／流程與介面合理性審查員**：在 390px 手機螢幕底部塞三排共 12 顆按鈕、且把無確認的 `↺ New` 放在 `36px` 矮條裡跟 `↶ Undo` 當鄰居，是標準的拇指誤觸炸彈；另外 `Create Room` 後彈窗不自動關閉卻留著 `Apply & Start` 重開牌局，實戰一定會有人重洗掉自己的房間。
- **✂️ 80/20 減法極簡師**：首屏一打開就強制展示 84 格 52 張記牌矩陣、兩處重複的外觀選單、以及「Clamp to 0」「Handover Keys」「Zero-trust Mental Poker (SRA)」這種工程師內心戲，把 62 顆按鈕砍掉 1/3 才對得起九九的聚會本色。
- **🚀 病毒傳播與分享顧問**：QR 碼、帶規則 `#rules=` 連結和 10 題殘局挑戰連結底子很好，但敗在結算畫面的 `Share` 只會吐出同一條通用規則網址，沒有「我在 4 人九九撐過 38 手零失誤勝出」的戰報分享文案，且 P2P 牌譜匯出全是 `"??"` 直接報錯。
- **😈 魔鬼代言人**：你號稱「Zero-Trust Mental Poker (SRA)」，結果 `app.js` 是房主單機跑完 `MP.runFullProtocol` 再用明文把牌發給大家，連自己廣播出去的 `mp_card_key` 客端都沒寫接收程式！這不是零信任，這是「房主全信任但附帶數學驗算單」，千萬別被自己寫的密碼學註解騙了。
- **🎯 領域／目標族群專家**：台灣九九老手最在意「誰還有 `♠A` 跟 `K`」和「5 指定／7 換牌的節奏」，這個引擎的雙選停用邊界提示與 CRN AI 強度非常對味；唯獨「10 題殘局」藏在 `Play Record` 裡、且殘局沒有「重試本題」鈕，浪費了極佳的練習體驗。

> **⚖️ 評審團觀點衝突標註**：
> - **✂️ 減法極簡師** 主張砍掉預設顯示的 84 格 `4×13` 矩陣與手牌功能小角標（`.eff-pip`），還原純粹牌桌；**🎯 領域專家** 則認為新手極需要 `.eff-pip` 提示與殘餘關鍵牌數量才不會一直記錯 `5` 跟 `J`。**折衷建議**：預設只保留精簡的「7 個關鍵牌剩餘膠囊（`♠A×1 K×4…`）」、4×13 矩陣做成預設收合的「展開 52 張全表」，`.eff-pip` 則在說明內或右上提供一鍵開關（新手預設開、老手可關）。

---

## 4. 🏆 Top 3 最該改的高槓桿升級建議

1. **【投入小 × 爽度最高】手機底部三排收斂為兩排＋救回 44px 拇指熱區與誤觸防護**
   - **哪裡**：`index.html` `.hand-actions`、`mobile-quick-bar`、`mobile-tabs` 與 `style.css` L1176–1290。
   - **怎麼改**：
     1. 讓「已選 1 選項牌再點一次」改為**取消選取**（想直接出牌可用 `雙擊` 或按顯眼的深松綠主鍵 `#primaryActionBtn`），即可拿掉冗餘的 `#clearSelBtn`；將 `#sortBtn` 縮為 `#seatSelf` 旁的小膠囊鈕。
     2. 把 `.mobile-quick-bar` 內 `.mq-btn` 高度拉回 `44px`，把高風險的 `#mNewBtn`（`↺ New`）與 `#resetScoreBtn` 加上「局中進行時跳確認 Toast／Confirm」或將 `↺ New` 移離 `↶ Undo` 旁。
     3. 修復 `.table-felt .act-btn.primary` 樣式（改為 `#38574a` 深松綠白字），確立首屏唯一強調色焦點。
2. **【修真 Bug × 護城河正名】修復 P2P 牌譜 `"??"` 炸裂、殘局重試鍵與 P2P 實況誠實文案**
   - **哪裡**：`app.js`（`startNewRound`、`commitAction`、`handleP2PMessage`、`applyUndoStep`、`modeDialog` 按鈕）、`ninetynine-core.js`、`locales.js`。
   - **怎麼改**：
     1. 讓 `Mode` 彈窗點 `Create Room` / `Join` 成功後自動關閉彈窗（或切換為獨立房間等候狀態不再顯示 `Apply & Start` 重洗鍵）。
     2. P2P 模式中若尚未支援跨端分散式金鑰交換，禁用或隱藏有 `"??"` 缺牌的 `#ioBtn` 牌譜匯出（或僅允許在 `phase === 'ended'` 且所有實牌已知後匯出完整牌譜），並將 `p2pCryptoNote` 與 `leaveToAiBtn` 改為白話說實話（「房主連線發牌＋賽後牌堆防篡改驗證」與「離桌並由 AI 接手」），同時清理無用的 `mp_card_key` 廣播或補齊接手。
     3. `#puzzleBanner` 旁新增 `#puzzleRetryBtn`（重試本題）與「下一題」，避免按 `↺ New` 就被踢出題庫。
3. **【零成本拉升留存與傳播】把「殘局題庫」拉到顯眼入口＋結算戰報分享文**
   - **哪裡**：`index.html` `.side-toolbar` / `#modeDialog`、`app.js` `openShareDialog()` 與 `keydown`。
   - **怎麼改**：
     1. 把 `#puzzleBtn`（10 道殘局）從 `Record` 分頁拉到 `#modeDialog` 玩法分頁（與 Solo／Pass & Play／Online P2P 並列）或 `.side-toolbar`，讓新玩家一眼看得到這個差異化王牌。
     2. `#resultShareBtn` 開啟分享時預填戰績摘要文案（例：「我在九九（台灣規則 4 人局）第 38 手零失誤吃雞！點連結挑戰同副規則／殘局」），真正觸發聚會炫耀傳播。
     3. 順手加上桌面快捷鍵：`1–5` 選牌、`Enter` 出牌、`Z` 悔棋、`H` 提示。

---

## 5. 💎 最值得保留、千萬別改壞的原亮點

- **無印良品紙感與松綠桌布＋純 SVG 幾何宮廷牌（`poker-cards.js` / `style.css`）**：無外部圖片與 CDN、4 套低刺激配色（含色盲友善四色花色）與 `tabular-nums` 等寬數字不抖動，質感極佳。
- **中央 `0 → 99` 漸變圓環表盤與方向膠囊（`#dialWrap` / `#dirBadge`）**：安全綠→暖橘→90+警示紅→99 爆紅的視覺反饋讓「剩幾點會爆」1 秒直覺看懂，是本案最具辨識度的 UI 核心。
- **雙選功能牌的「停用邊界按鈕」（`renderActionChoiceBar`）**：99 點時點 `10` 會同時顯示禁用的 `+10 → 109` 與可點的 `−10 → 89`，不用翻說明書就看懂規則上限。
- **6 道自動化品質閘門與 5ms CRN AI（`ninetynine-ai.js` / `AUDIT_REPORT.md`）**：L1–L6 嚴格分級、不偷看暗牌的 `makeVisibleState` 與 1,500 局複式測試紀律，是極少見的高品質工程底座。

---

## 6. 📋 給開發窗口的討論起手式（精準改版指令）

> 以下是「九九 (`ninety-nine`)」深度審查後的高優先改版討論清單，建議依序確認並排入 `v002`：
>
> 1. **手機拇指熱區與主視覺焦點瘦身（`index.html` / `style.css` / `app.js`）**：修正 `.table-felt .act-btn.primary` 為唯一深松綠強調色（`#38574a`）；將已選牌再次點擊改為取消選取（移除 `#clearSelBtn`），把手機底部三排 12 顆按鈕收斂成兩排並確保 `.mq-btn` ≥44×44px；為 `↺ New` 與 `Reset` 加上防誤觸保護。
> 2. **P2P 誠實定調與 3 個實作漏洞修復（`app.js` / `ninetynine-core.js`）**：修復 P2P 負數佔位 `drawPile` 導致 `exportRecord` 產出 `"??"` 且 `importRecord` 必爆的缺陷；在 `Create Room` / `Join` 後自動收合 `#modeDialog` 避免誤按 `Apply & Start` 重洗開局；將「Zero-Trust Mental Poker」改為白話準確描述（房主發牌＋SRA 賽後驗證）、移除未實作接收端的 `mp_card_key` 廣播、修正 P2P 悔棋與重洗狀態同步。
> 3. **去工程師腔與資訊減法（`locales.js` / `index.html`）**：將 `Clamp to 0`、`Handover Keys` 等黑話改為玩家日常語言；移除 `#helpDialog` 與 `#modeDialog` 重複的外觀設定；預設精簡顯示關鍵保命牌剩餘數，將 84 格 52 張全矩陣改為可展開區塊。
> 4. **殘局曝光、重試鈕與戰報分享（`index.html` / `app.js`）**：將 10 道殘局入口拉到模式選單顯眼處、在 `#puzzleBanner` 補上「重試本題」、為 `#resultShareBtn` 加上勝出回合戰績分享文，並補齊桌面鍵盤流（`1–5`、`Enter`、`Z`、`H`）。

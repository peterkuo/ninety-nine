# Ninety-Nine (`ninety-nine`) v001 · 6 道品質驗收報告

> 驗收日期：2026-12-25  
> 環境：Windows PowerShell 5.1 / Node.js v24.20.0 / Microsoft Edge Headless CDP

## 總覽

| 關卡 | 工具／腳本 | 結果 | 關鍵證據 |
| --- | --- | --- | --- |
| 靜態檢查 | `webapp-kit/tools/stability-lint.mjs ninety-nine` | **PASS** | `0 error(s), 0 warn(s)` |
| 套件規範檢查 | `node --test tools/verify.mjs` | **PASS** | **16/16 通過**（18 語系、中文偵測、`offline.html` 白名單、`sw.js`、`preview.mjs`、GoatCounter、R042＋許願箱連結、無重複 ID） |
| Gate 1 獨立差分測試 | `node tools/test-differential.mjs` | **PASS** | **2,400 局**（2–6 人／台灣／歐美／7 換牌／1·3 命／clamp·block）、**636,989 手**、13,762 次爆點、18,643 次自動重洗，**0 差異** |
| Gate 2 不變量與視野隔離 | `node tools/test-properties.mjs` | **PASS** | 10 題經典殘局全合法且 52 張守恆、2–6P 全變體守恆、嚴格 `makeVisibleState` 零暗牌／牌庫外洩、隱藏牌洗亂 L4 決策 100% 不變、**20 次牌譜往返一致**、零 `-0` |
| Gate 3 AI 分級校準 | `node tools/calibrate-levels.mjs --deals 150` | **PASS** | 2Hi+2Lo 互換座位複式賽 **300 局/組（共 1,500 局）** 全線單調遞增、`illegal=0`、`missedTactics=0`、`jitter=0`、L6 P95 **5.19ms**（上限 1000ms） |
| Gate 4 定向變異測試 | `node tools/test-mutation.mjs` | **PASS** | **12/12 KILLED（0 survived）**（涵蓋 ♠A、K、99 上限、4 迴轉、5 指定、10 夾 0、Q−20、歐美 9 Pass、淘汰回收、爆點歸零、零和計分、視野外洩） |
| Gate 5 加密與 P2P 對抗 | `node tools/test-crypto-p2p.mjs` | **PASS** | 257-bit 安全質數 $p=2q+1$、$Q_p$ 二次剩餘編碼、Mode A＋Mode B（2–6 人全數通過）、棄牌重洗 SRA 往返、離開交棒金鑰、5/5 竄改拒絕、觀戰過濾器、獨立前綴 `taione-n99-` |
| Gate 6 雙視窗無頭 E2E | `node tools/test-e2e-edge.mjs` | **PASS** | 桌機 `1280×800` / 手機 `390×844` / 6 人桌 / `ar` RTL / `de` 皆 **0px 水平溢出**；手機 4 分頁保留選牌；`◎ Eval` 自動切頁；`p6`/`p4` 雙選選項列與 5 目標鈕；QR `<svg>` `184×184`；`↶ 悔棋 │ ↷ 前進` 對稱；`#ioDialog` 匯出還原；雙分頁 P2P（Host+Guest）；`file://` 離線單檔；**0 Console Error** |

## Gate 3 詳細校準數據（2Hi + 2Lo Duplicate，每組 300 局）

| 對戰組合 | 高階勝率 | 平均 EV（零和） | 生存回合差 | P95 延遲（高階） | 判定 |
| --- | ---: | ---: | ---: | ---: | :---: |
| L2 vs L1 | **93.0%** | **+27.93** | +54.44 plies | 0.01 ms | OK |
| L3 vs L2 | **55.0%** | **+5.53** | +8.15 plies | 0.00 ms | OK |
| L4 vs L3 | **57.3%** | **+1.80** | -1.33 plies | 0.01 ms | OK |
| L5 vs L4 | **58.0%** | **+0.73** | +1.25 plies | 1.66 ms | OK |
| L6 vs L5 | **52.7%** | **+0.73** | +0.54 plies | 5.19 ms | OK |

> 說明：L1=0.00ms。L4 採無機率精算基礎啟發式；L5 加入貝氏牌數追蹤＋超幾何爆點機率與 28 組零配置 CRN 模擬；L6 深度擴展至 80 組零配置 CRN（200 plies 上限），且 P95 僅 **5.19ms**。

## 實機待測項目（發布後補驗）
- iPhone Safari / 主畫面安裝版實測觸控與安全區留白。
- Android Chrome 雙機跨網路 WebRTC（PeerJS Cloud）實連線與斷線 90 秒重連視窗。
- 15 種次要語系（`ja`～`th`）後續將說明長文與題庫標題進一步在地化（核心介面、操作鈕、更新說明與署名已完成 18 語系）。

# Ninety-Nine（九九）專案規範

- **定位**：撲克牌類家族第 18 款作品，純靜態免費休閒聚會生存牌遊戲（2～6 人，零賭博邊界）。
- **母版與共享規範**：遵循 [POKER-GAME-SPEC.md](../webapp-kit/docs/POKER-GAME-SPEC.md)、[KNOWLEDGE-POKER.md](../webapp-kit/docs/KNOWLEDGE-POKER.md) 與 `webapp-kit` 共用規範。
- **核心設計原則**：
  - 預設台灣主流規則（`♠A=0`、`4=迴轉`、`5=指定`、`10=±10`、`J=Pass`、`Q=±20`、`K=99`），一鍵切換歐美經典與台灣 7 換牌瘋狂版，並全鏈路同步編入 `NINETYNINE-RECORD v1`、分享連結、題庫與 P2P 開房。
  - 直接沿用四件套：`poker-cards.js`、`mental-poker.js`（Mode A＋Mode B 逐張補牌與棄牌重洗）、`p2p-net.js`（獨立前綴 `taione-n99-`）、`qr.js`。
  - 嚴守靜態安全檢查：全專案禁用 `location.reload`（含註解，一律改 `location.replace(location.href)`）、避開 `重做`/`讓子`/CDN、`<details id="versions">` 包入 `<!-- web:install -->`、`offline.html` 排除 `p2p-net.js` 並僅放行 R042 `moreApps` 與 `feedback/?...` 前綴。
- **開發與驗收**：修改後必重跑 `node tools/offline.mjs`、`node --test tools/verify.mjs` 與受影響品質閘門。發布須另行確認授權。

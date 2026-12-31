# 回饋

本檔記任務中發現之自有套件、全域技能、全域設定之調整與抽提提案,一條一列,只增不改(處置結果另記一列,寫明承接哪一列).回饋是紀錄與提案,實際修改走通報管道.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-06 | 全域技能 | role-coder-for-validate(Step 6 漏做掃描) | 建議增列一項〈轉交下層之數值參數〉:套件把 `opt` 之數值原樣轉交下層函數(逾時、個數、埠號)時,上層之判定須與下層對該參數之有效範圍同一(同一判定函數與同一 `use`/`min`/`max`),並先轉成數值再交;否則上層判為有效而下層判為無效者,會被下層悄悄換成其預設值(形狀:上層以 `ispint` 把關,`Infinity`、`'0x10'`、超過 2147483647 者通過,下層 `execCli` 判無效而退回 120000 毫秒,與文件載明之「不設限」相反,測試因只測 1000 與 -1 全綠);回歸表之輸入類別宜由「舊判定之放行集合減去新判定之放行集合」反推,含字串型(`'Infinity'`、`'1e400'`、`'0b11'`、`'9007199254740993'`),只列數字型會漏(外審指出,初版缺此類) | `src/WLdap.mjs:137-144`;`sgud/rule/rulebook.md` RB17;修前紅:`test/unit-WLdap.test.mjs`「opt.timeout 之有效計時」12 列採用 120000 |
| 2026-12-06 | 全域技能 | role-coder-for-test(§8 計時器相關測試) | 建議補一條觀察手法:被測函數把逾時交給下層、而下層不提供觀察回調時,於子行程載入被測模組之前包 `child_process.spawn`(並 `module.syncBuiltinESMExports()`)與全域 `setTimeout`,記「spawn 後第一個 `setTimeout` 之延遲」即下層實際採用之逾時,不必等它逾時;逾時觸發時下層另起 `taskkill` 與 3 秒保險計時器,須依 spawn 之檔名過濾 | `test/tools/runWLdap.mjs`(`recordTimer`、`optList`、`$special`);`sgud/exp/experience.md`〈opt.timeout 之判定與觀察〉 |
| 2026-12-30 | 自有套件 | w-ldap(`srcVB`,待下次重建執行檔) | #3 `ldappath` 內全部 `ldap` 字樣(不分大小寫,含主機名與 DN 內者)皆被換成大寫 `LDAP`;應只換開頭之 scheme | `srcVB/connLDAP/run.vb` 之 `Replace(ldappath, "ldap", "LDAP")`;`sgud/state/state.md` 待辦(ld1811 之 e/3) |
| 2026-12-30 | 自有套件 | w-ldap(`srcVB`,待下次重建執行檔) | #4 `Main` 執行前由系統或 .NET 載入器輸出之錯誤採系統字碼頁,非 UTF-8 語系之主機上 `code[<N>]:` 之後之文字可能無法閱讀;重建時評估是否於 JS 端依字碼頁解碼,或於文件載明 | `sgud/state/state.md` 待辦(ld1811 之 e/5) |
| 2026-12-30 | 自有套件 | wsemi(`b642str`) | #5 `b642str` 以 crypto-js 解碼,記憶體增加量約為內容之 42 倍(10 MB 實測),50 MB 內容即逾 1 GB;建議於 Node 端改用 `Buffer`,瀏覽器端於有 `Uint8Array.fromBase64` 時使用它(該庫 `b642u8arr` 之註解已記此替換),或至少於 JSDoc 註明大型內容之替代作法.本套件已改用 `Buffer.from(text, 'base64')` 加 `u8arr2str`,增加量約 2 倍 | `sgud/rule/rulebook.md` RB22;`test/unit-judgeResultValue.test.mjs`〈內容之編碼〉之記憶體倍數案 |
| 2026-12-30 | 自有套件 | wsemi(`j2o`) | #6 建議加一選項,使超出安全整數範圍之整數以原文字串回傳(`JSON.parse` 還原函數之 `context.source`,Node 24、26 可用);凡轉接 64 位元整數之套件(目錄服務、資料庫)皆有此需要,現由本套件自寫 `keepBigInt` | `src/judgeResult.mjs` 之 `keepBigInt`;`sgud/rule/rulebook.md` RB21 |
| 2026-12-31 | 處置(承 #5) | wsemi(`b642str`) | 已擴充:wsemi 1.9.132 之 `b642str` 不再以 crypto-js 解碼,22 MB 內容解碼加解析共約 2.4 倍;本套件已改用 `b642str` 之狀態模式,`not base64` 之格式檢查仍由本套件先做(`b642str` 不驗證格式) | `src/judgeResult.mjs`;`sgud/rule/rulebook.md` RB22 |
| 2026-12-31 | 處置(承 #6) | wsemi(`j2o`) | 已擴充:wsemi 1.9.132 之 `j2o` 有 `useUnsafeIntText`,且能分出「不是 JSON」與「根不是物件」.本套件未換用:巢狀約 2,000 層以上之合法 JSON,現行寫法為 `not json` 而 `j2o` 解析成功,其餘結果相同;執行檔之輸出只有數層,是否換用待裁示 | `src/judgeResult.mjs` 之 `keepBigInt`;`sgud/rule/rulebook.md` RB21 |

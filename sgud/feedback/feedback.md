# 回饋

本檔記任務中發現之自有套件、全域技能、全域設定之調整與抽提提案,一條一列,只增不改(處置結果另記一列,寫明承接哪一列).回饋是紀錄與提案,實際修改走通報管道.

| 日期 | 類別 | 對象 | 內容 | 依據 |
|---|---|---|---|---|
| 2026-12-06 | 全域技能 | role-coder-for-validate(Step 6 漏做掃描) | 建議增列一項〈轉交下層之數值參數〉:套件把 `opt` 之數值原樣轉交下層函數(逾時、個數、埠號)時,上層之判定須與下層對該參數之有效範圍同一(同一判定函數與同一 `use`/`min`/`max`),並先轉成數值再交;否則上層判為有效而下層判為無效者,會被下層悄悄換成其預設值(形狀:上層以 `ispint` 把關,`Infinity`、`'0x10'`、超過 2147483647 者通過,下層 `execCli` 判無效而退回 120000 毫秒,與文件載明之「不設限」相反,測試因只測 1000 與 -1 全綠);回歸表之輸入類別宜由「舊判定之放行集合減去新判定之放行集合」反推,含字串型(`'Infinity'`、`'1e400'`、`'0b11'`、`'9007199254740993'`),只列數字型會漏(外審指出,初版缺此類) | `src/WLdap.mjs:137-144`;`sgud/rule/rulebook.md` RB17;修前紅:`test/unit-WLdap.test.mjs`「opt.timeout 之有效計時」12 列採用 120000 |
| 2026-12-06 | 全域技能 | role-coder-for-test(§8 計時器相關測試) | 建議補一條觀察手法:被測函數把逾時交給下層、而下層不提供觀察回調時,於子行程載入被測模組之前包 `child_process.spawn`(並 `module.syncBuiltinESMExports()`)與全域 `setTimeout`,記「spawn 後第一個 `setTimeout` 之延遲」即下層實際採用之逾時,不必等它逾時;逾時觸發時下層另起 `taskkill` 與 3 秒保險計時器,須依 spawn 之檔名過濾 | `test/tools/runWLdap.mjs`(`recordTimer`、`optList`、`$special`);`sgud/exp/experience.md`〈opt.timeout 之判定與觀察〉 |

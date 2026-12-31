# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,過程寫入 `sgud/exp/experience.md`.接續工作先讀本檔.

> 狀態基準:2026-12-31(任務 lb1988;以下所述含晚於 1.0.109 之改動).

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試檔 | 說明 |
|---|---|---|---|---|
| `WLdap(input, opt)`:logIn / listUsers,結局判定(失敗關閉、字串拒絕) | 完成 | RB1–RB8、RB17、RB21、RB22 | `unit-judgeResult`、`unit-judgeResultValue`、`unit-WLdap`、`api-ldap-sambaAd` | 呼叫 .NET exe(stdin 傳入 base64(JSON)),輸出檔判定;`opt.ver`(4.5/4.6/4.7.2/4.8)、`opt.timeout`(只計 exe 之執行時間);超出安全整數範圍之整數以字串回傳 |
| `input`、`opt` 之檢測 | 完成 | RB18 | `unit-WLdapInput` | 經 wsemi `getOptReader`:只收一般物件、只讀自有鍵、每鍵一次;`input` 為空物件或未給時得 `mode` 之固定字串;`opt.debug`、`opt.funLog` 可輸出 `opt` 之無效鍵警告 |
| 外部執行檔組 `connLDAP`(四版 exe + `Newtonsoft.Json.dll`)取得 | 完成(依主控之制式規格〈外部執行檔之存放下載校驗與離線〉) | RB12、RB13、RB15、RB16 | `unit-binManifest`(T1、T2)、`api-ensureBins`(T3~T7 檔案組版、入口攔截)、`unit-WLdap`(取得失敗、組內缺版本) | 釘選模式;清單 `bin/manifest.json`(commit `3ecddc12fd51f46eb5790f7e8eaac8aa0084ca0a`);`src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由其一處檢測(`unit-ensureBinsOpt`);`WLdap.ensureBins` 靜態屬性;首次使用才下載,不在 postinstall |
| 輸出檔之落點、讀取與清除 | 完成;exe 端限制見已知缺口 | RB3、RB14、RB19、RB20 | `unit-getOutPlace`、`unit-WLdap`、`unit-WLdapOutput`、`unit-cleanOutputs` | 暫存夾與 exe 之根相同:相對路徑導向 `os.tmpdir()`;根不同(跨磁碟機、不同網路共用含同伺服器者):退回 exe 所在夾;暫時讀不到者重讀(至多 1750 毫秒);每個行程第一次呼叫時清除逾 24 小時之遺留檔 |
| 公開範例(README、JSDoc、`g.mjs`)可執行 | 完成 | RB23 | `unit-examples` | 以替身執行檔實際執行範例原文 |
| Samba AD DC 整合測試 | 完成 | RB10、RB11 | `api-ldap-sambaAd` | Docker(Linux 容器);沙箱 exe 組經 ensureBins 自離線鏡像取得 |
| UMD 打包(`dist/w-ldap.umd.js`) | 設定已補 external(`url`、`crypto`、`stream`、`stream/promises`、`os`);`dist/` 由發布流程產製 | RB15 | 無自動化測試(2026-12-30 於暫存夾試建,以替身 exe 實跑通過,外部依賴清單與 `dist/` 相同) | 套件根由 `dist/` 的上一層推得 |

## 已知缺口與待辦

- 下次重建執行檔時一併處理(皆在 `srcVB`,重建後清單雜湊與釘選提交隨之更新):
  - `ldappath` 內全部 `ldap` 字樣皆被換成大寫,應只換開頭之 scheme(ld1811 之 e/3;`run.vb` 之 `Replace(ldappath, "ldap", "LDAP")`).
  - `Main` 執行前由系統或 .NET 載入器輸出之錯誤不是 UTF-8,`code[<N>]:` 之後之文字可能無法閱讀(ld1811 之 e/5).
  - exe 不接受絕對輸出路徑(`getOutputPath` 以字串串接):暫存夾與快取夾之根不同時輸出檔只能寫在快取夾(須可寫);是否改寫待使用者裁示.
- `W_BIN_CACHE` 以 `\\?\` 前綴給定時,替身執行檔無法寫出輸出檔(`code[99]`,路徑中有不合法的字元);真執行檔未驗,文件亦未載明是否支援此寫法.
- 不同網路共用之落點只以純路徑計算驗過(`unit-getOutPlace`),未在真實之網路共用上執行.
- `api-ldap-sambaAd` 未驗時間類屬性(如 `accountexpires`)經真 exe 回傳之型別;大整數以字串回傳目前由替身與 `judgeResult` 之測試涵蓋.
- `sgud/rule/rulebook.md` 已逾 30KB,下次整理時依類型分冊.
- 建置輸出(`OutputPath` = `bin/connLDAP/`)會多出 `connLDAP.exe`、`connLDAP.exe.config`、`connLDAP.pdb`、`*.xml`:`.gitignore` 已列,但重建後須依 RB13 手動複製改名各版 exe 並刪除多餘檔,再產生清單;此流程未自動化.
- 與 Windows Server AD 之差異未驗(見規則帳本已知限制).
- lw951 審查之 L7、L10 併主控排程第 917、920 項,處置以主控為準(見經驗檔〈歷輪驗證紀錄〉).

## 最近一次驗證

- **lb1988(2026-12-31,晚於 1.0.109)**:外審之修正輪.輸出檔落點改以路徑之根判定(RB14)、`input` 只以一般物件判定(RB18)、「清除先於啟動」補驗先後(RB20)、base64 解碼改用 wsemi `b642str`(RB22);未知鍵之警告規則只改文件.
  - 測試共 149 案(wsemi 1.9.132,Node 26.15.1);本輪執行 130 案,130 passing / 0 failing / 0 pending.未執行 19 案:`api-ldap-sambaAd` 11 案、`unit-WLdap`〈真 exe〉4 案、`api-ensureBins` 經主函數啟動真執行檔 4 案.
  - 變異檢查:改動行 20 項與逐項改回 6 項,全數被殺.新舊對拍:`judgeResult` 2,000 份不同 0;`getOutPlace` 20,000 組中只有根不同之 1,492 組改變落點.
  - `dist/`、`docs/` 未重建.
- **ld1811(2026-12-30,晚於 1.0.108)**:四件外審之修正輪.大整數以字串回傳(RB21)、`input`／`opt` 之讀法(RB18)、輸出檔之重讀與遺留檔之清除(RB19、RB20)、解碼改用 `Buffer`(RB22)、暫存夾轉絕對路徑(RB14)、範例可執行(RB23);`opt.timeout` 之範圍只改文件.
  - 全套 `npm test`(wsemi 1.9.130,Node 26.15.1)145 passing / 0 failing / 0 pending,含 Docker Samba 整合 11 案.
  - 變異檢查 123 項:122 項被殺,1 項為等價(警告標籤);逐項改回 27 項皆至少一案轉紅.
  - 未改:exe 之兩項(見待辦);`dist/`、`docs/` 未重建.
- 歷輪紀錄見 `sgud/exp/experience.md`〈歷輪驗證紀錄〉.
- 版本:`package.json` 為 1.0.109,lb1988 之改動晚於此版.

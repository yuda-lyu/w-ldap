# 狀態(現況)

本檔記當前已開發功能之最新狀態:各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本.只記現況,過程寫入 `sgud/exp/experience.md`.接續工作先讀本檔.

> 狀態基準:2026-10-29(任務 20261028054319 bin-ldap,工作樹未提交、未發布;`package.json` 版本 1.0.39 未動).

## 功能現況

| 功能 | 狀態 | 規則帳本 | 測試檔 | 說明 |
|---|---|---|---|---|
| `WLdap(input, opt)`:logIn / listUsers,結局判定(失敗關閉、字串拒絕) | 完成 | RB1–RB8 | `unit-judgeResult`、`unit-WLdap`、`api-ldap-sambaAd` | 呼叫 .NET exe(stdin 傳入 base64(JSON)),輸出檔判定;`opt.ver`(4.5/4.6/4.7.2/4.8)、`opt.timeout` |
| 外部執行檔組 `connLDAP`(四版 exe + `Newtonsoft.Json.dll`)取得 | 完成(依主控之制式規格〈外部執行檔之存放下載校驗與離線〉) | RB12、RB13、RB15、RB16 | `unit-binManifest`(T1、T2)、`api-ensureBins`(T3~T7 檔案組版、入口攔截)、`unit-WLdap`(取得失敗、組內缺版本) | 釘選模式;清單 `bin/manifest.json`(commit `3ecddc12fd51f46eb5790f7e8eaac8aa0084ca0a`);`src/ensureBins.mjs` 轉呼叫 wsemi `fsEnsureBins`(wsemi 1.9.30);`WLdap.ensureBins` 靜態屬性;首次使用才下載,不在 postinstall |
| 輸出檔落點 | 完成;exe 端限制見已知缺口 | RB14 | `unit-getOutPlace`、`unit-WLdap` | 同磁碟機:相對路徑導向 `os.tmpdir()`;跨磁碟機:退回 exe 所在夾 |
| Samba AD DC 整合測試 | 完成 | RB10、RB11 | `api-ldap-sambaAd` | Docker(Linux 容器);沙箱 exe 組經 ensureBins 自離線鏡像取得 |
| UMD 打包(`dist/w-ldap.umd.js`) | 設定已補 external(`url`、`crypto`、`stream`、`stream/promises`、`os`);`dist/` 由發布流程產製,本輪未重建受追蹤之 `dist/` | RB15 | 無自動化測試(2026-10-29 於 `./tmp` 試建並離線取得 exe 組通過) | 套件根由 `dist/` 的上一層推得 |

## 已知缺口與待辦

- exe 不接受絕對輸出路徑(`srcVB/connLDAP/run.vb:73-76` 以字串串接):跨磁碟機時輸出檔只能寫在快取夾(須可寫).根治須改 `getOutputPath` 並重建 exe(清單雜湊與釘選提交隨之更新,U1 流程),待使用者裁示.
- 建置輸出(`OutputPath` = `bin/connLDAP/`)會多出 `connLDAP.exe`、`connLDAP.exe.config`、`connLDAP.pdb`、`*.xml`:`.gitignore` 已列,但重建後須依 RB13 手動複製改名各版 exe 並刪除多餘檔,再產生清單;此流程未自動化.
- `srcVB/connLDAP/bin/Debug`、`obj/Debug` 之建置產物仍受 git 追蹤(不入 npm 包;`git rm` 為主控職權,本輪未動).
- 與 Windows Server AD 之差異未驗(見規則帳本已知限制).

## 最近一次驗證

- 2026-12-06(任務 lw951,第 951 項③,工作樹未提交、未發布;`package.json` 版本 1.0.91 未動):①`opt.timeout` 改以 wsemi `iseint(v, { use: 'timer', min: 1 })` 判定並轉值(RB17):有效整數(1~2147483647,數字或數字字串)原樣交 `execCli`,超界或非預期者視為未給、不設限(2147483647),不再被 `execCli` 退回 120000 毫秒(修前紅:`unit-WLdap` 之計時 36 列中 12 列採用 120000、訊息 1 案回顯原字串;修後全綠);②`judgeResult` 去除手剝 BOM(`trim` 已含 U+FEFF)、`error` 欄改 `isstr`(行為等價,以新增之 BOM 組合案與 `error` 各型別案釘住);③`test/tools/runWLdap.mjs` 新增 `optList`、`recordTimer`、`$special` 供測試記錄 `execCli` 實際採用之逾時.全套 `npm test` 100 passing / 0 failing(含 Docker Samba 整合;基準 96;新增 4 案:`unit-WLdap` 2、`unit-judgeResult` 2);未連動升版,README 已補〈Option: opt.timeout〉與〈Breaking changes: opt.timeout〉.未處理(併他項):L7 併第 917 項、L10 併第 920 項(皆待主控);L1~L3、L5、L6、L8、L11、L13、L14 保留.

- 2026-11-18(跟跑 wsemi 1.9.64,V20): 離線缺檔(`E_OFFLINE_MISSING`)之訊息不再含路徑與 sha256,`api-ensureBins` 之 T6 兩案、環境變數案、套件根案、主函數字串案與 `unit-WLdap` 之離線缺檔案改驗 `err.missing[]`(含 `bundle.files[]` 逐檔、鏡像欄位),`WLdap()` 之字串改為只含組名與「呼叫 `ensureBins()` 讀 `err.missing[]`」之固定說明(`ensureBins[E_OFFLINE_MISSING]: …`),README 已補放置位置之讀法;全套 `npm test` 96 passing / 0 failing(修前 90 passing + 6 failing);包裝之 2 式變異(字串夾帶快取路徑、改回透傳)各被 `unit-WLdap` 之離線缺檔案與 `api-ensureBins` 之主函數字串案 2/2 殺.
- 現況(2026-12-15,wsemi 1.9.114;未發布): `src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由 wsemi 一處檢測(非一般物件或不可讀即以 `E_ARG` 拒收,只取自有屬性、每鍵讀一次,不收 `pkgRoot`、`floatingManifestUrl`),本套件不自行解構.測試 `test/unit-ensureBinsOpt.test.mjs`(4 案).

- 2026-10-29:全套 `npm test` 綠(含 Docker Samba 整合),見該任務(bin-ldap)之修正報告;主控之 scan-bins 工具以 `--only w-ldap` 檢查為 OK.
- 最近一次發布版本:未發布(1.0.39 為發布前版本).

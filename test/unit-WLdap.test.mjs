import assert from 'assert'
import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import h from './tools/wldapHarness.mjs'


//斷言之依據: WLdap 之 JSDoc 與 run02 需求述語(R/P 編號); 括號內為 run01 審計表 A、B 之列號
//替身(test/tools/StubConnLdap.cs)於 before 以 csc 編譯至 test/_tmp/unit-WLdap/, after 刪除; 除平台案例外僅於 Windows 執行
//每案之沙箱為迷你套件(見 test/tools/wldapHarness.mjs): WLdap 經真正的 ensureBins 自沙箱鏡像離線取得 exe 組(快取在沙箱 bin-cache/), 輸出檔落在沙箱的 TEMP(tmp/)


let pw = 'P@ss-秘密-😀-123'
let base = () => ({ mode: 'logIn', account: 'test-user', password: pw, ldappath: 'LDAP://stub' })
let b64 = (s) => Buffer.from(s, 'utf8').toString('base64')
let rejectPrefixes = ['spawn[', 'code[', 'timeout[', 'invalid output from connLDAP:', 'connLDAP exited without output file']


describe('unit-WLdap', function() {

    let fdRoot = h.fdTmp('unit-WLdap')
    let fpStub = path.join(fdRoot, 'StubConnLdap.exe')

    //stub, 以替身跑一案
    let stub = (name, behavior, c = {}) => {
        let fd = h.makeSandbox(fdRoot, name, { exe: 'stub', fpStub, behavior })
        return h.runWLdap(fd, { input: base(), ...c })
    }

    //expectReject, 拒絕值須為字串(R04)
    let expectReject = (r, msg) => {
        assert.strict.equal(r.outcome, 'reject', JSON.stringify(r.value))
        assert.strict.equal(r.valueType, 'string', JSON.stringify(r.value))
        if (msg !== undefined) {
            assert.strict.equal(r.value, msg)
        }
    }

    before(function() {
        h.rmrf(fdRoot)
        fs.mkdirSync(fdRoot, { recursive: true })
        if (h.isWin) {
            h.compileCs(path.join(h.fdTools, 'StubConnLdap.cs'), fpStub, ['System.Web.Extensions.dll'])
        }
    })

    after(function() {
        h.rmrf(fdRoot)
    })

    it('非 Windows → 以字串拒絕(A01)', function() {
        let fd = h.makeSandbox(fdRoot, 'platform', { exe: 'none' })
        let r = h.runWLdap(fd, { input: base(), fakePlatform: 'linux' })
        expectReject(r, 'operating system is not windows')
    })

    describe('替身 exe', function() {

        before(function() {
            if (!h.isWin) {
                this.skip()
            }
        })

        it('exe 以非 0 結束且不寫檔 → code[N] 字串並帶 exe 之 stderr(P01b, A13)', function() {
            let r = stub('exit3-nofile', { exitCode: 3, stderr: 'stub-boom', file: 'none' })
            expectReject(r)
            assert.ok(r.value.startsWith('code[3]:'), r.value)
            assert.ok(r.value.includes('stub-boom'), r.value)
        })

        it('exe 以 0 結束但不寫檔 → 拒絕而非 resolve(P01c, A15)', function() {
            expectReject(stub('exit0-nofile', { file: 'none' }), 'connLDAP exited without output file')
        })

        it('輸出非 base64 → 拒絕(P01d, A18)', function() {
            expectReject(stub('notb64', { file: 'raw', content: '@@not-base64@@' }), 'invalid output from connLDAP: not base64')
        })

        it('輸出為 base64 但非 JSON → 拒絕(P01d, A19)', function() {
            expectReject(stub('notjson', { file: 'json', content: 'not json at all' }), 'invalid output from connLDAP: not json')
        })

        it('輸出為 0 位元組或只有 BOM → 拒絕(P01d, A16, A17)', function() {
            expectReject(stub('empty0', { file: 'raw', content: '', bom: false }), 'invalid output from connLDAP: empty')
            expectReject(stub('bomonly', { file: 'raw', content: '', bom: true }), 'invalid output from connLDAP: empty')
        })

        it('輸出根非物件 → 拒絕(P01d, A21, A24)', function() {
            expectReject(stub('rootnull', { file: 'json', content: 'null' }), 'invalid output from connLDAP: not an object')
            expectReject(stub('rootarr', { file: 'json', content: '[1,2]' }), 'invalid output from connLDAP: not an object')
        })

        it('輸出物件兩鍵皆無 → 拒絕(P01g, A25)', function() {
            expectReject(stub('neither', { file: 'json', content: '{"foo":1}' }), 'invalid output from connLDAP: no success or error')
        })

        it('輸出 error 為空字串 → 拒絕而非 resolve(P01e, A27)', function() {
            expectReject(stub('erroremtpy', { file: 'json', content: '{"error":""}' }), 'connLDAP reported an empty error')
        })

        it('輸出 error 為非空字串 → 以原文拒絕(P01e, A26)', function() {
            expectReject(stub('errorx', { file: 'json', content: '{"error":"x"}' }), 'x')
        })

        it('輸出 success 為物件 → resolve 其值(P01f, A28)', function() {
            let r = stub('success', { file: 'json', content: '{"success":{"a":1}}' })
            assert.strict.equal(r.outcome, 'resolve')
            assert.strict.deepEqual(r.value, { a: 1 })
        })

        it('輸出 {success:null} → resolve 整個物件(R08, A29)', function() {
            let r = stub('successnull', { file: 'json', content: '{"success":null}' })
            assert.strict.equal(r.outcome, 'resolve')
            assert.strict.deepEqual(r.value, { success: null })
        })

        it('exe 成功但輸出檔被他程序占用 → 仍依 exe 結果 resolve, 清理不決定結局(R02, A31)', function() {
            let r = stub('locked', { file: 'json', content: '{"success":{"a":1}}', holdMs: 3000 })
            assert.strict.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.strict.deepEqual(r.value, { a: 1 })
        })

        it('exe 非有效 PE(spawn 同步失敗)→ spawn[ 字串而非 Error(P01a, R04, A10)', function() {
            let fd = h.makeSandbox(fdRoot, 'notpe', { exe: 'notpe' })
            let r = h.runWLdap(fd, { input: base() })
            expectReject(r)
            assert.ok(r.value.startsWith('spawn['), r.value)
        })

        it('失敗路徑不寫 console(R03, N5)', function() {
            let r1 = stub('log-exit3', { exitCode: 3, stderr: 'stub-boom', file: 'none' })
            let fd = h.makeSandbox(fdRoot, 'log-notpe', { exe: 'notpe' })
            let r2 = h.runWLdap(fd, { input: base() })
            assert.strict.deepEqual(r1.logs, [])
            assert.strict.deepEqual(r2.logs, [])
        })

        it('輸入經 stdin 交給 exe, 命令列不含密碼與輸入之 base64(P06a, R06)', function() {
            let r = stub('channel', { file: 'echo' })
            assert.strict.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            let stdin = (r.stubStdin || '').trim()
            let received = stdin ? JSON.parse(Buffer.from(stdin, 'base64').toString('utf8')) : {}
            assert.strict.equal(received.password, pw)
            assert.ok(!r.stubCmdline.includes(pw), r.stubCmdline)
            assert.ok(!r.stubCmdline.includes(stdin), r.stubCmdline)
            //命令列只剩 exe 路徑
            let rest = r.stubCmdline.trim().replace(/^"[^"]*"|^\S+/, '').trim()
            assert.strict.equal(rest, '', r.stubCmdline)
        })

        it('不改動呼叫端物件, 自帶之內部鍵與額外鍵不送給 exe(R05, A37, B01, B07)', function() {
            let input = { ...base(), '__System:OutputFilename': 'caller-value', 'extraKey': 'not-for-exe' }
            let r = stub('nomutate', { file: 'echo' }, { input })
            assert.strict.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.strict.deepEqual(r.after, r.before)
            //內部輸出檔名由 WLdap 決定(非呼叫端給的 caller-value): 相對於 exe 所在資料夾指向暫存夾之相對路徑, 檔名為 _wldap_<id>
            assert.ok(/^(\.\.\\)+tmp\\_wldap_[0-9A-Za-z]{32}$/.test(r.value['__System:OutputFilename']), r.value['__System:OutputFilename'])
            assert.strict.deepEqual(Object.keys(r.value).sort(), ['__System:OutputFilename', 'account', 'ldappath', 'mode', 'password'])
        })

        it('freeze 與 seal 之 input 可正常呼叫(R05, A07, B02, B03)', function() {
            let r1 = stub('freeze', { file: 'json', content: '{"success":{"a":1}}' }, { freeze: true })
            let r2 = stub('seal', { file: 'json', content: '{"success":{"a":1}}' }, { seal: true })
            assert.strict.equal(r1.outcome, 'resolve', JSON.stringify(r1.value))
            assert.strict.equal(r2.outcome, 'resolve', JSON.stringify(r2.value))
        })

        it('額外鍵為 BigInt 或循環參照不影響呼叫且不送給 exe(R05, A08)', function() {
            let r1 = stub('bigint', { file: 'echo' }, { extra: 'bigint' })
            let r2 = stub('circular', { file: 'echo' }, { extra: 'circular' })
            assert.strict.equal(r1.outcome, 'resolve', JSON.stringify(r1.value))
            assert.strict.equal(r2.outcome, 'resolve', JSON.stringify(r2.value))
            assert.ok(!('extra' in r1.value))
            assert.ok(!('extra' in r2.value))
        })

        it('opt.timeout 逾時 → timeout[Nms] 字串且 exe 已被終止(R07, P01i)', function() {
            let t0 = Date.now()
            let r = stub('timeout', { sleepMs: 8000, file: 'json', content: '{"success":{"a":1}}' }, { opt: { timeout: 1000 } })
            let ms = Date.now() - t0
            expectReject(r)
            assert.ok(r.value.startsWith('timeout[1000ms]'), r.value)
            assert.ok(ms < 7000, `${ms}ms`)
            assert.strict.equal(h.isAlive(r.stubPid), false)
        })

        it('opt.timeout 非正整數視為未給, 不逾時(R07)', function() {
            let r1 = stub('timeout-neg', { sleepMs: 1500, file: 'json', content: '{"success":{"a":1}}' }, { opt: { timeout: -1 } })
            let r2 = stub('timeout-str', { sleepMs: 1500, file: 'json', content: '{"success":{"a":1}}' }, { opt: { timeout: 'abc' } })
            assert.strict.equal(r1.outcome, 'resolve', JSON.stringify(r1.value))
            assert.strict.equal(r2.outcome, 'resolve', JSON.stringify(r2.value))
        })

        it('opt.timeout 之有效計時: 有效整數(1~2147483647, 可為數字字串)原樣採用, 其餘一律視為未給(不設限=2147483647), 不退回 execCli 之預設 120000(R07, 中4/L4)', function() {
            let max = 2147483647
            //[說明, opt, 預期 execCli 實際採用之逾時毫秒]; 預期值取自 JSDoc(opt.timeout 為 1~2147483647 之整數, 未給或非預期者不設限)與 execCli 之有效範圍(1~2147483647)
            let rows = [
                ['未給', {}, max],
                ['null', { timeout: null }, max],
                ['1(下界)', { timeout: 1 }, 1],
                ['1000', { timeout: 1000 }, 1000],
                ['2147483647(上界)', { timeout: 2147483647 }, 2147483647],
                ['數字字串 \'1000\'', { timeout: '1000' }, 1000],
                ['含空白之數字字串', { timeout: ' 1000 ' }, 1000],
                ['指數寫法之數字字串 \'1e3\'', { timeout: '1e3' }, 1000],
                ['2147483648(上界+1)', { timeout: 2147483648 }, max],
                ['3000000000', { timeout: 3000000000 }, max],
                ['Infinity', { timeout: { $special: 'Infinity' } }, max],
                ['-Infinity', { timeout: { $special: '-Infinity' } }, max],
                ['2 ** 60', { timeout: 2 ** 60 }, max],
                ['\'0x10\'', { timeout: '0x10' }, max],
                ['超界之數字字串 \'3000000000\'', { timeout: '3000000000' }, max],
                ['數字字串 \'2147483647\'(上界)', { timeout: '2147483647' }, max],
                ['數字字串 \'2147483648\'(上界+1)', { timeout: '2147483648' }, max],
                ['\'+1000\'', { timeout: '+1000' }, 1000],
                ['\'1.0\'', { timeout: '1.0' }, 1],
                ['\'Infinity\'', { timeout: 'Infinity' }, max],
                ['\'1e400\'(溢位)', { timeout: '1e400' }, max],
                ['\'0b11\'(二進位)', { timeout: '0b11' }, max],
                ['\'0o7\'(八進位)', { timeout: '0o7' }, max],
                ['\'9007199254740993\'(非安全整數)', { timeout: '9007199254740993' }, max],
                ['0', { timeout: 0 }, max],
                ['-1', { timeout: -1 }, max],
                ['1.5', { timeout: 1.5 }, max],
                ['\'1.5\'', { timeout: '1.5' }, max],
                ['NaN', { timeout: { $special: 'NaN' } }, max],
                ['\'abc\'', { timeout: 'abc' }, max],
                ['空字串', { timeout: '' }, max],
                ['true', { timeout: true }, max],
                ['物件', { timeout: { a: 1 } }, max],
                ['空陣列', { timeout: [] }, max],
                ['包裝物件 new Number(5)', { timeout: { $special: 'wrapNumber' } }, max],
                ['BigInt', { timeout: { $special: 'bigint' } }, max],
            ]

            //前提: 預期值不含 execCli 之預設 120000(修前超界者即退回該值), 且同時含上界、下界與中間值, 使取值錯誤(夾限、退回預設、未轉值)無法與預期巧合
            assert.ok(rows.every((x) => x[2] !== 120000), '預期值不得含 execCli 之預設 120000')
            let wants = new Set(rows.map((x) => x[2]))
            assert.ok(wants.has(1) && wants.has(1000) && wants.has(max) && wants.size === 3, `預期值須恰為下界 1、中間值 1000、上界 ${max} 三種: ${[...wants].join(',')}`)

            let fd = h.makeSandbox(fdRoot, 'timeout-eff', { exe: 'stub', fpStub, behavior: { file: 'json', content: '{"success":{"a":1}}' } })
            let r = h.runWLdap(fd, { input: base(), recordTimer: true, optList: rows.map((x) => x[1]) })
            assert.strict.equal(r.list.length, rows.length)

            //逐列比對, 不符者全部收集後一次斷言(失敗時列出所有不符之列)
            let bad = []
            r.list.forEach((x, i) => {
                let [name, , expected] = rows[i]

                //逾時時 execCli 另起 taskkill 並設 3 秒保險計時器, 故只取啟動 exe 後之那一個
                let ts = x.timers.filter((t) => t.file === 'connLDAP.net4.8.exe')
                if (ts.length !== 1) {
                    bad.push(`${name}: 啟動 exe 後之計時器應恰 1 個, 實為 ${JSON.stringify(x.timers)}`)
                    return
                }
                if (ts[0].delay !== expected) {
                    bad.push(`${name}: execCli 採用之逾時為 ${ts[0].delay}, 應為 ${expected}`)
                }

                //不設限者不得逾時; 1 毫秒、1000 毫秒者是否逾時取決於 exe 啟動快慢, 不斷言結局
                if (expected === max && x.outcome !== 'resolve') {
                    bad.push(`${name}: 不設限卻 ${x.outcome}: ${JSON.stringify(x.value)}`)
                }
            })
            assert.strict.deepEqual(bad, [])
        })

        it('opt.timeout 為含空白或指數寫法之數字字串 → 逾時訊息為轉值後之數字, 不回顯原字串(R07, 中4/L4)', function() {
            let t0 = Date.now()
            let fd = h.makeSandbox(fdRoot, 'timeout-msg', { exe: 'stub', fpStub, behavior: { sleepMs: 8000, file: 'json', content: '{"success":{"a":1}}' } })
            let r = h.runWLdap(fd, { input: base(), recordTimer: true, optList: [{ timeout: ' 1000 ' }, { timeout: '1e3' }, { timeout: '1000' }] })
            let ms = Date.now() - t0
            assert.strict.equal(r.list.length, 3)
            r.list.forEach((x, i) => {
                expectReject(x)
                assert.ok(x.value.startsWith('timeout[1000ms]:'), `${i}: ${x.value}`)
                assert.strict.equal(x.timers.find((t) => t.file === 'connLDAP.net4.8.exe').delay, 1000, `${i}`)
            })
            assert.ok(ms < 24000, `${ms}ms`)
            assert.strict.equal(h.isAlive(r.stubPid), false)
        })

        it('並發 20 次各自對應且無殘檔(A36)', function() {
            let fd = h.makeSandbox(fdRoot, 'parallel', { exe: 'stub', fpStub, behavior: { file: 'echo' } })
            let r = h.runWLdap(fd, { input: base(), parallel: 20 })
            assert.strict.equal(r.parallel.length, 20)
            r.parallel.forEach((x, i) => {
                assert.strict.equal(x.outcome, 'resolve', JSON.stringify(x.value))
                assert.strict.equal(x.value.password, `pw-${i}`)
            })
            assert.strict.deepEqual(r.filesInTmp, [])
            assert.strict.deepEqual(r.filesInCache.filter((f) => path.posix.basename(f).startsWith('_')), [])
        })

        it('輸出檔落在作業系統暫存夾而非 exe 所在之快取夾, 用畢即刪(制式規格 §9)', function() {
            let r = stub('outplace', { file: 'echo' })
            assert.strict.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            //替身記錄之輸出檔實際路徑: 在沙箱的 TEMP(tmp/)之下, 檔名即交給 exe 之 __System:OutputFilename 去掉相對前綴後的 _wldap_<id>
            let fdTmpCase = path.join(fdRoot, 'outplace', 'tmp')
            let fpOut = path.resolve(r.stubOutPath)
            assert.strict.equal(path.dirname(fpOut).toLowerCase(), fdTmpCase.toLowerCase(), r.stubOutPath)
            assert.strict.equal(path.basename(fpOut), path.basename(r.value['__System:OutputFilename']))
            //交給 exe 的是相對於 exe 所在資料夾的相對路徑(exe 以字串串接, 不吃絕對路徑)
            assert.ok(r.value['__System:OutputFilename'].startsWith('..\\'), r.value['__System:OutputFilename'])
            assert.strict.deepEqual(r.filesInTmp, [])
            //快取夾內只有清單所列之 exe, 沒有輸出檔或其他檔
            assert.strict.equal(r.filesInCache.length, 1, r.filesInCache.join(','))
            assert.ok(r.filesInCache[0].endsWith('/connLDAP.net4.8.exe'), r.filesInCache[0])
        })

        it('暫存夾與快取夾在不同磁碟機 → 輸出檔退而寫在 exe 所在資料夾, 仍正確判定並用畢即刪(getOutPlace 之退回路徑)', function() {
            let fd = h.makeSandbox(fdRoot, 'cross-drive', { exe: 'stub', fpStub, behavior: { file: 'echo' } })
            let fdDrive = path.join(fd, 'drive')
            fs.mkdirSync(fdDrive, { recursive: true })
            //快取放在以 subst 暫掛的磁碟機(W_BIN_CACHE=<代號>:\), 暫存夾(TEMP)在沙箱所在之磁碟機
            let m = h.withSubstDrive(fdDrive, (letter) => {
                let r = h.runWLdap(fd, { input: base() }, { W_BIN_CACHE: `${letter}:\\` })
                //另於快取夾與暫存夾各放一個 48 小時前遺留之輸出檔, 由下一個行程呼叫一次
                let fdBundle = path.dirname(r.stubOutPath)
                let fdTmpCase = path.join(fd, 'tmp')
                let t = new Date(Date.now() - 48 * 3600 * 1000)
                for (let fdt of [fdBundle, fdTmpCase]) {
                    let fp = path.join(fdt, `_wldap_${'0'.repeat(32)}`)
                    fs.writeFileSync(fp, 'x', 'utf8')
                    fs.utimesSync(fp, t, t)
                }
                let r2 = h.runWLdap(fd, { input: base() }, { W_BIN_CACHE: `${letter}:\\` })
                return { letter, r, r2 }
            })
            if (m === null) {
                this.skip()
            }
            let { letter, r, r2 } = m.value
            assert.strict.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            //遺留之輸出檔只清除本次輸出檔所在之資料夾(此處為快取夾)者, 組內之檔不動(快取夾之檢查見下)
            assert.strict.equal(r2.outcome, 'resolve', JSON.stringify(r2.value))
            assert.strict.deepEqual(r2.filesInTmp, [`_wldap_${'0'.repeat(32)}`])
            //交給 exe 的是不含路徑之 _wldap_<id>(無相對路徑可達暫存夾), exe 寫在快取夾(此處即 <代號>:\w-ldap\<組識別>\)
            assert.ok(/^_wldap_[0-9A-Za-z]{32}$/.test(r.value['__System:OutputFilename']), r.value['__System:OutputFilename'])
            assert.ok(r.stubOutPath.toLowerCase().startsWith(`${letter}:\\w-ldap\\`.toLowerCase()), r.stubOutPath)
            //用畢即刪: 快取夾(經 fdDrive 檢視)只剩 exe, 暫存夾無檔
            assert.strict.deepEqual(h.listFiles(fdDrive).map((f) => path.posix.basename(f)), ['connLDAP.net4.8.exe'])
            assert.strict.deepEqual(r.filesInTmp, [])
        })

        it('清單的組內沒有所選版本之 exe → 以字串拒絕且不啟動(opt.ver 與 bin/manifest.json 不一致)', function() {
            let r = stub('ver-not-in-bundle', { file: 'echo' }, { opt: { ver: '4.5' } })
            expectReject(r, 'connLDAP.net4.5.exe is not in the bundle of connLDAP')
            assert.strict.equal(r.stubPid, null, '不得啟動 exe')
        })

        it('取得 exe 失敗(離線且鏡像無檔)→ ensureBins[E_OFFLINE_MISSING] 字串, 訊息只含組名與固定說明(不含路徑與 sha256), 缺的檔與應放位置見 ensureBins() 之 err.missing[], 不啟動(E3, V20)', function() {
            let fd = h.makeSandbox(fdRoot, 'offline-missing', { exe: 'stub', fpStub, behavior: { file: 'echo' } })
            h.rmrf(path.join(fd, 'mirror'))
            let r = h.runWLdap(fd, { input: base() })
            expectReject(r)
            assert.ok(r.value.startsWith('ensureBins[E_OFFLINE_MISSING]: '), r.value)

            //V20: 字串含組名與固定說明(離線準備請呼叫 ensureBins() 並讀 err.missing[]), 不含快取路徑、鏡像路徑與 sha256(原案以字串內含檔名與快取路徑驗)
            let man = JSON.parse(fs.readFileSync(path.join(fd, 'bin', 'manifest.json'), 'utf8'))
            let ents = man.bundles[0].files
            assert.ok(r.value.includes('connLDAP'), r.value)
            assert.ok(r.value.includes('ensureBins()') && r.value.includes('err.missing[]'), r.value)
            for (let s of [path.join(fd, 'bin-cache'), path.join(fd, 'mirror'), fd, ...ents.map((e) => e.sha256)]) {
                assert.ok(!r.value.includes(s), `字串不得含: ${s}`)
            }
            assert.ok(!r.value.includes(pw), '訊息不含密碼')
            assert.strict.equal(r.stubPid, null, '不得啟動 exe')

            //缺的檔與應放位置: 同環境(同沙箱)呼叫 ensureBins() 之 err.missing[](規格 O3、T6)
            let e = h.runEnsure(fd)
            assert.strict.equal(e.ok, false)
            assert.strict.equal(e.code, 'E_OFFLINE_MISSING', e.message)
            assert.strict.equal(e.missing.length, 1)
            assert.strict.equal(e.missing[0].name, 'connLDAP')
            assert.strict.equal(path.resolve(e.missing[0].cachePath).startsWith(path.resolve(fd, 'bin-cache') + path.sep), true, e.missing[0].cachePath)
            assert.strict.deepStrictEqual(e.missing[0].bundle.files.map((f) => [f.path, f.sha256, f.size, f.missing]), ents.map((x) => [x.path, x.sha256, x.size, true]))
            assert.strict.equal(path.resolve(e.missing[0].mirrorPath), path.resolve(fd, 'mirror', 'w-ldap', e.missing[0].bundle.id))
        })

    })

    describe('真 exe(不需 AD、不連網)', function() {

        before(function() {
            if (!h.isWin) {
                this.skip()
            }
        })

        it('經 stdin 之輸入被 exe 正確解析: ldappath 非 ADsPath → exe 回報之 LDAP 錯誤原文(P06b, A26)', function() {
            let fd = h.makeSandbox(fdRoot, 'real-adspath', { exe: 'real' })
            let r = h.runWLdap(fd, { input: { ...base(), ldappath: 'not-an-adspath' } })
            expectReject(r)
            assert.ok(r.value.trim().length > 0)
            assert.ok(!rejectPrefixes.some((p) => r.value.startsWith(p)), r.value)
            assert.strict.deepEqual(r.filesInTmp, [])
            assert.strict.deepEqual(r.filesInCache.filter((f) => path.posix.basename(f).startsWith('_')), [])
            //exe 自快取之組資料夾啟動並載入相鄰之 Newtonsoft.Json.dll(缺 dll 時為 code[1], 見下一案), 快取內為整組五檔
            assert.strict.deepEqual(r.filesInCache.map((f) => path.posix.basename(f)), ['Newtonsoft.Json.dll', 'connLDAP.net4.5.exe', 'connLDAP.net4.6.exe', 'connLDAP.net4.7.2.exe', 'connLDAP.net4.8.exe'])
        })

        it('缺 Newtonsoft.Json.dll → code[1] 並指出原因, 不再遮蔽(P06d, N2, A15)', function() {
            let fd = h.makeSandbox(fdRoot, 'real-nonewtonsoft', { exe: 'real', newtonsoft: false })
            let r = h.runWLdap(fd, { input: base() })
            expectReject(r)
            assert.ok(r.value.startsWith('code[1]:'), r.value)
            assert.ok(r.value.includes('Newtonsoft.Json'), r.value)
        })

        it('exe 不接受命令列輸入: 帶參數執行 → 非 0 結束且 stderr 說明須用 stdin, 不寫輸出檔(P06c)', function() {
            let fd = h.makeSandbox(fdRoot, 'real-args', { exe: 'real' })
            let fpExe = path.join(fd, 'files', 'connLDAP.net4.8.exe')
            let payload = { ...base(), 'ldappath': 'not-an-adspath', '__System:OutputFilename': '_args' }
            let r = cp.spawnSync(fpExe, [b64(JSON.stringify(payload))], { input: '', windowsHide: true, timeout: 60000 })
            assert.notStrictEqual(r.status, 0)
            assert.ok(r.stderr.toString('utf8').includes('stdin'), r.stderr.toString('utf8'))
            assert.strict.equal(fs.existsSync(path.join(fd, 'files', '_args')), false)
        })

        it('像日期之密碼不被 exe 改寫(P06e, N3)', function() {
            let fd = h.makeSandbox(fdRoot, 'real-parse', { exe: 'real' })
            let fdSrc = path.join(fd, 'files')
            fs.copyFileSync(path.join(fdSrc, 'connLDAP.net4.8.exe'), path.join(fdSrc, 'connLDAP.exe'))
            let fpProbe = path.join(fdSrc, 'ExeParseProbe.exe')
            h.compileCs(path.join(h.fdTools, 'ExeParseProbe.cs'), fpProbe, [path.join(fdSrc, 'connLDAP.exe'), 'Microsoft.VisualBasic.dll'])
            for (let p of ['2020-01-01T00:00:00', '1999-12-31T23:59:59.123+08:00', '/Date(0)/', pw]) {
                let fpOut = path.join(fdSrc, 'probe-out.txt')
                let payload = { 'mode': 'logIn', 'account': 'test-user', 'password': p, 'ldappath': 'LDAP://x', '__System:OutputFilename': '_x' }
                let r = cp.spawnSync(fpProbe, [b64(JSON.stringify(payload)), fpOut], { windowsHide: true, timeout: 60000 })
                assert.strict.equal(r.status, 0, String(r.stderr))
                assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), p)
            }
        })

    })

})

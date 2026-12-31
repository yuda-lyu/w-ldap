import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import h from './tools/wldapHarness.mjs'


//斷言之依據: WLdap 之 JSDoc 與 README〈Output file〉〈Option: opt.timeout〉
//替身與沙箱同 unit-WLdap.test.mjs; 清除遺留檔之各案只在沙箱自己之暫存夾(子行程之 TEMP)內進行


let pw = 'P@ss-秘密-😀-123'
let base = () => ({ mode: 'logIn', account: 'test-user', password: pw, ldappath: 'LDAP://stub' })
let ok = { file: 'json', content: '{"success":{"a":1}}' }
let hour = 3600 * 1000
let id32 = '0123456789abcdefghijABCDEFGHIJ99'


describe('unit-WLdapOutput', function() {

    let fdRoot = h.fdTmp('unit-WLdapOutput')
    let fpStub = path.join(fdRoot, 'StubConnLdap.exe')
    let sandbox = (name, behavior) => h.makeSandbox(fdRoot, name, { exe: 'stub', fpStub, behavior })

    //setAge, 把檔案或資料夾之最後修改設為 ms 毫秒前
    let setAge = (fp, ms) => {
        let t = new Date(Date.now() - ms)
        fs.utimesSync(fp, t, t)
    }

    //put, 建立最後修改於 ms 毫秒前之檔
    let put = (fp, ms) => {
        fs.writeFileSync(fp, 'x', 'utf8')
        setAge(fp, ms)
    }

    before(function() {
        if (!h.isWin) {
            this.skip()
        }
        h.rmrf(fdRoot)
        fs.mkdirSync(fdRoot, { recursive: true })
        h.compileCs(path.join(h.fdTools, 'StubConnLdap.cs'), fpStub, ['System.Web.Extensions.dll'])
    })

    after(function() {
        h.rmrf(fdRoot)
    })

    describe('讀取輸出檔', function() {

        it('輸出檔暫時讀不到(EBUSY、EPERM、EACCES)→ 稍後重讀, 結果與未被占用時相同', function() {
            for (let code of ['EBUSY', 'EPERM', 'EACCES']) {
                let r = h.runWLdap(sandbox(`retry-${code}`, ok), { input: base(), readFail: { code, times: 2 } })
                assert.equal(r.outcome, 'resolve', `${code}: ${JSON.stringify(r.value)}`)
                assert.deepEqual(r.value, { a: 1 })
                assert.equal(r.outReads, 3, code)
                assert.deepEqual(r.waits, [50, 100], code)
                assert.deepEqual(r.filesInTmp, [], code)
            }
        })

        it('一直讀不到 → 重讀有上限(等待合計 2 秒內), 以固定開頭之字串拒絕, 並刪除輸出檔', function() {
            let r = h.runWLdap(sandbox('retry-max', ok), { input: base(), readFail: { code: 'EBUSY', times: 1000 } })
            assert.equal(r.outcome, 'reject')
            assert.equal(r.value, 'invalid output from connLDAP: unreadable(EBUSY EBUSY: injected)')
            assert.equal(r.outReads, 7)
            assert.deepEqual(r.waits, [50, 100, 200, 300, 500, 600]) //規則帳本 RB19: 至多 7 次, 等待合計 1750 毫秒
            assert.deepEqual(r.filesInTmp, [])
        })

        it('輸出檔不存在(ENOENT)或其他讀取錯誤 → 不重讀', function() {
            let r1 = h.runWLdap(sandbox('noretry-ENOENT', ok), { input: base(), readFail: { code: 'ENOENT', times: 1 } })
            assert.equal(r1.value, 'connLDAP exited without output file')
            assert.equal(r1.outReads, 1)
            let r2 = h.runWLdap(sandbox('noretry-EIO', ok), { input: base(), readFail: { code: 'EIO', times: 1 } })
            assert.equal(r2.value, 'invalid output from connLDAP: unreadable(EIO EIO: injected)')
            assert.equal(r2.outReads, 1)
            assert.deepEqual([...r1.waits, ...r2.waits], [])
        })

        it('內容不合格式 → 不重讀', function() {
            let r = h.runWLdap(sandbox('noretry-format', { file: 'raw', content: '@@' }), { input: base() })
            assert.equal(r.value, 'invalid output from connLDAP: not base64')
            assert.equal(r.outReads, 1)
        })

        it('輸出檔確實被他程序以不共用之模式開啟約 1.2 秒 → 仍 resolve', function() {
            let r = h.runWLdap(sandbox('retry-real', { ...ok, holdMs: 1200, holdShare: 'none' }), { input: base() })
            assert.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.deepEqual(r.value, { a: 1 })
        })

        it('exe 以非 0 結束 → 不讀輸出檔, 但仍刪除', function() {
            let r = h.runWLdap(sandbox('exit3-file', { ...ok, exitCode: 3, stderr: 'stub-boom' }), { input: base() })
            assert.equal(r.outcome, 'reject')
            assert.equal(r.value, 'code[3]:\nstub-boom')
            assert.equal(r.outReads, 0)
            assert.ok(r.stubOutPath, '前提: 替身確有寫出輸出檔')
            assert.deepEqual(r.filesInTmp, [])
        })

        it('輸出含超出安全整數之整數 → 經整條流程後為原文字串', function() {
            let r = h.runWLdap(sandbox('bigint', { file: 'json', content: '{"success":{"Path":"LDAP://stub/CN=u","Properties":{"accountexpires":[9223372036854775807],"useraccountcontrol":[512]}}}' }), { input: base() })
            assert.deepEqual(r.value, { Path: 'LDAP://stub/CN=u', Properties: { accountexpires: ['9223372036854775807'], useraccountcontrol: [512] } })
        })

    })

    describe('輸出檔之位置', function() {

        it('檔名為 _wldap_ 加 32 碼英數字', function() {
            let r = h.runWLdap(sandbox('prefix', { file: 'echo' }), { input: base() })
            assert.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.match(path.win32.basename(r.value['__System:OutputFilename']), /^_wldap_[0-9A-Za-z]{32}$/)
        })

        it('TEMP 為相對路徑, 呼叫後工作目錄改變 → 輸出檔仍在呼叫當時之暫存夾, 正常讀取並刪除', function() {
            let fd = sandbox('relative-temp', ok)
            let fdOther = path.join(fd, 'other')
            fs.mkdirSync(path.join(fdOther, 'tmp'), { recursive: true })
            let r = h.runWLdap(fd, { input: base(), chdirTo: fdOther }, { TEMP: 'tmp', TMP: 'tmp' })
            assert.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.equal(path.dirname(r.stubOutPath).toLowerCase(), path.join(fd, 'tmp').toLowerCase())
            assert.deepEqual(r.filesInTmp, [])
            assert.deepEqual(h.listFiles(fdOther), [])
        })

    })

    describe('清除遺留之輸出檔', function() {

        it('行程第一次呼叫時刪除: 檔名完整相符、一般檔案、最後修改逾 24 小時者; 其餘一律不動', function() {
            let fd = sandbox('clean', ok)
            let fdTmp = path.join(fd, 'tmp')
            let at = (fn) => path.join(fdTmp, fn)

            //應刪: 逾 24 小時
            let gone = [`_wldap_${id32}`, `_wldap_${'0'.repeat(32)}`, `_wldap_${'z'.repeat(32)}`]
            put(at(gone[0]), 48 * hour)
            put(at(gone[1]), 24 * hour + 60 * 1000)
            put(at(gone[2]), 400 * 24 * hour)

            //應留: 較新者(他行程可能執行中)
            let kept = [`_wldap_${'1'.repeat(32)}`, `_wldap_${'2'.repeat(32)}`]
            put(at(kept[0]), 0)
            put(at(kept[1]), 24 * hour - 60 * 1000)

            //應留: 名稱不完全相符者(含舊格式)
            for (let fn of [`_${id32}`, `_wldap_${id32.slice(1)}`, `_wldap_${id32}0`, `_wldap_${id32}.txt`, `x_wldap_${id32}`, `_wldap_${id32.slice(1)}-`, `_wldap${id32}`, 'report.txt']) {
                put(at(fn), 48 * hour)
                kept.push(fn)
            }

            //應留: 同名格式之資料夾, 與指向他處資料夾之連結
            let fdSame = at(`_wldap_${'3'.repeat(32)}`)
            fs.mkdirSync(fdSame)
            put(path.join(fdSame, 'inner.txt'), 48 * hour)
            setAge(fdSame, 48 * hour)
            let fdTarget = path.join(fd, 'target')
            fs.mkdirSync(fdTarget)
            put(path.join(fdTarget, 'far.txt'), 48 * hour)
            setAge(fdTarget, 48 * hour)
            let fdLink = at(`_wldap_${'4'.repeat(32)}`)
            fs.symlinkSync(fdTarget, fdLink, 'junction')

            try {
                let r = h.runWLdap(fd, { input: base() })
                assert.equal(r.outcome, 'resolve', JSON.stringify(r.value))
                assert.deepEqual(fs.readdirSync(fdTmp).sort(), [...kept, path.basename(fdSame), path.basename(fdLink)].sort())
                assert.deepEqual(fs.readdirSync(fdSame), ['inner.txt'])
                assert.deepEqual(fs.readdirSync(fdTarget), ['far.txt'])
            }
            finally {
                fs.rmdirSync(fdLink) //只移除連結
            }
        })

        it('每個行程只於第一次呼叫時清除', function() {
            let fd = sandbox('clean-once', ok)
            let fp1 = path.join(fd, 'tmp', `_wldap_${'5'.repeat(32)}`)
            let fp2 = path.join(fd, 'tmp', `_wldap_${'6'.repeat(32)}`)
            let r = h.runWLdap(fd, { calls: [{ input: base(), stale: fp1 }, { input: base(), stale: fp2 }] })
            assert.deepEqual(r.list.map((x) => x.outcome), ['resolve', 'resolve'])
            assert.deepEqual(r.filesInTmp, [path.basename(fp2)])
            //下一個行程才清除
            assert.deepEqual(h.runWLdap(fd, { input: base() }).filesInTmp, [])
        })

        it('清除於啟動 exe 之前完成: 全部遺留檔刪除完成後才啟動 exe', function() {
            let fd = sandbox('clean-first', ok)
            let fns = ['7', '8', '9'].map((s) => `_wldap_${s.repeat(32)}`)
            fns.forEach((fn) => put(path.join(fd, 'tmp', fn), 48 * hour))
            let r = h.runWLdap(fd, { input: base(), cleanSlow: 300, recordOrder: true }) //列舉延後: 未等清除即啟動者, 啟動之紀錄必在刪除之前
            assert.equal(r.outcome, 'resolve', JSON.stringify(r.value))
            assert.deepEqual([...r.order.slice(0, -1)].sort(), fns.map((fn) => `unlink ${fn}`))
            assert.equal(r.order.at(-1), 'spawn connLDAP.net4.8.exe')
            assert.deepEqual(r.filesInTmp, [])
        })

        it('列舉或刪除失敗 → 略過, 不影響呼叫之結果', function() {
            for (let cleanFail of ['readdir', 'unlink']) {
                let fd = sandbox(`clean-fail-${cleanFail}`, ok)
                let fns = ['7', '8'].map((s) => `_wldap_${s.repeat(32)}`)
                fns.forEach((fn) => put(path.join(fd, 'tmp', fn), 48 * hour))
                let r = h.runWLdap(fd, { input: base(), cleanFail })
                assert.equal(r.outcome, 'resolve', `${cleanFail}: ${JSON.stringify(r.value)}`)
                assert.deepEqual(r.value, { a: 1 })
                assert.deepEqual(r.logs, [])
                assert.deepEqual(r.filesInTmp, fns, cleanFail)
            }
        })

    })

    describe('opt.timeout 之範圍', function() {

        it('首次取得執行檔之時間不計入 opt.timeout; exe 之執行時間才計入', function() {
            let fd = sandbox('timeout-scope', ok)
            let r = h.runWLdap(fd, { slowMirror: { fd: path.join(fd, 'mirror'), ms: 2200 }, calls: [{ input: base(), opt: { timeout: 2000 } }] })
            assert.equal(r.mirrorHits, 1, '前提: 執行檔取自慢鏡像, 且只此一次之延遲(2200)已逾 timeout(2000)')
            assert.equal(r.list[0].outcome, 'resolve', JSON.stringify(r.list[0].value))
        })

    })

})

import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import h from './tools/wldapHarness.mjs'


//斷言之依據: WLdap 之 JSDoc 與 README〈Input and options〉(input、opt 須為一般物件, 只讀自有鍵且每鍵只讀一次; 必要鍵無法讀取者以該鍵之固定字串拒絕, opt 之鍵無法讀取者視為未給; ldappath 無預設位址; 拒絕皆為字串且不含帳號與密碼)
//替身與沙箱同 unit-WLdap.test.mjs


let acc = 'acc-秘密-123'
let pw = 'P@ss-秘密-😀-123'
let base = () => ({ mode: 'logIn', account: acc, password: pw, ldappath: 'LDAP://stub' })
let max = 2147483647
let msgMode = `input.mode needs to be 'logIn' or 'listUsers'`
let msgOf = { mode: msgMode, account: 'invalid input.account', password: 'invalid input.password', ldappath: 'invalid input.ldappath' }
let keys = Object.keys(msgOf)
let msgVer = 'opt.ver needs to be one of 4.5, 4.6, 4.7.2 or 4.8'


describe('unit-WLdapInput', function() {

    let fdRoot = h.fdTmp('unit-WLdapInput')
    let fpStub = path.join(fdRoot, 'StubConnLdap.exe')

    //runCalls, 於同一沙箱依序呼叫, 回傳各次結果; 另斷言沒有輸出檔殘留
    let runCalls = (name, calls, c = {}) => {
        let fd = h.makeSandbox(fdRoot, name, { exe: 'stub', fpStub, behavior: { file: 'echo' } })
        let r = h.runWLdap(fd, { calls, ...c })
        assert.equal(r.list.length, calls.length)
        assert.deepEqual(r.filesInTmp, [])
        return r
    }

    //badReject, 不符[以 msg 拒絕, 為字串, 不含帳號與密碼, 不寫 console]者回傳說明, 相符回傳空陣列
    let badReject = (name, x, msg) => {
        let s = JSON.stringify(x.value)
        if (x.outcome !== 'reject' || x.valueType !== 'string' || x.value !== msg) {
            return [`${name}: ${x.outcome} ${s}`]
        }
        if (x.value.includes(pw) || x.value.includes(acc) || x.logs.length > 0) {
            return [`${name}: 訊息或主控台含多餘內容`]
        }
        return []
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

    it('input 非一般物件(類別實例、全部鍵皆為繼承、陣列、原始值、Map 等) → invalid input, 不啟動', function() {
        let rows = [
            ['null', { input: null }],
            ['數字', { input: 5 }],
            ['字串', { input: 'abc' }],
            ['布林', { input: true }],
            ['Map', { input: { $special: 'map' } }],
            ['包裝字串', { input: { $special: 'wrapString' } }],
            ['已撤銷之 Proxy', { input: { $special: 'revokedProxy' } }],
            ['空陣列', { input: [] }],
            ['陣列另掛各鍵', { input: base(), inputShape: { kind: 'array' } }],
            ['類別實例', { input: base(), inputShape: { kind: 'class' } }],
            ['全部鍵皆為繼承', { input: base(), inputShape: { kind: 'inherit' } }],
        ]
        let r = runCalls('input-kind', rows.map((x) => x[1]))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], 'invalid input')), [])
        assert.equal(r.stubPid, null)
    })

    it('空物件與未給之 input 為缺鍵之一般物件 → 以第一個缺少之鍵 mode 之固定字串拒絕, 不啟動', function() {
        let rows = [
            ['空物件', { input: {} }],
            ['無原型之空物件', { input: {}, inputShape: { kind: 'nullProto' } }],
            ['帶 Symbol.toStringTag 之空物件', { input: {}, inputShape: { kind: 'tagged' } }],
            ['未給', { input: { $special: 'undefined' } }],
        ]
        let r = runCalls('input-empty', rows.map((x) => x[1]))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], msgMode)), [])
        assert.equal(r.stubPid, null)
    })

    it('無原型或帶 Symbol.toStringTag 之 input 為一般物件, 正常呼叫', function() {
        for (let kind of ['nullProto', 'tagged']) {
            let r = runCalls(`input-${kind}`, [{ input: base(), inputShape: { kind } }])
            assert.equal(r.list[0].outcome, 'resolve', `${kind}: ${JSON.stringify(r.list[0].value)}`)
            assert.equal(r.list[0].value.password, pw, kind)
        }
    })

    it('帶 Symbol.toStringTag 之 input 缺鍵 → 仍以該鍵之固定字串拒絕', function() {
        let rows = keys.map((k) => {
            let input = base()
            delete input[k]
            return [k, { input, inputShape: { kind: 'tagged' } }]
        })
        let r = runCalls('input-tagged-keys', rows.map((x) => x[1]))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], msgOf[x[0]])), [])
        assert.equal(r.stubPid, null)
    })

    it('input 之必要鍵: 缺少、空字串、非字串、無法讀取者以該鍵之固定字串拒絕, 不啟動', function() {
        let values = [
            ['未給', { $special: 'undefined' }],
            ['null', null],
            ['空字串', ''],
            ['0', 0],
            ['123', 123],
            ['true', true],
            ['物件', { a: 1 }],
            ['陣列', ['logIn']],
            ['包裝字串', { $special: 'wrapString' }],
        ]
        let rows = []
        for (let k of keys) {
            let missing = base()
            delete missing[k]
            rows.push([`${k} 缺少`, k, { input: missing }])
            for (let [name, v] of values) {
                rows.push([`${k} 為${name}`, k, { input: { ...base(), [k]: v } }])
            }
            rows.push([`${k} 讀取即拋錯`, k, { input: base(), inputShape: { throwKeys: [k] } }])
        }
        rows.push(['mode 為清單外之字串', 'mode', { input: { ...base(), mode: 'login' } }])
        let r = runCalls('input-keys', rows.map((x) => x[2]))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], msgOf[x[1]])), [])
        assert.equal(r.stubPid, null)
        //讀取即拋錯之鍵確實被讀過, 且只讀一次
        for (let k of keys) {
            let i = rows.findIndex((x) => x[0] === `${k} 讀取即拋錯`)
            assert.deepEqual(r.list[i].inputReads, { [k]: 1 })
        }
    })

    it('input 只讀自有鍵: Object.prototype 上之同名鍵不採用', function() {
        let rows = keys.map((k) => {
            let input = base()
            delete input[k]
            return [k, { input, proto: { [k]: base()[k] } }]
        })
        let r = runCalls('input-proto', rows.map((x) => x[1]))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], msgOf[x[0]])), [])
        assert.equal(r.stubPid, null)
    })

    it('input 與 opt 每鍵只讀一次, 檢測之值即交給 exe 之值', function() {
        let r = runCalls('read-once', [{
            input: { ...base(), mode: 'listUsers' },
            inputShape: { countKeys: keys },
            opt: { ver: '4.8', timeout: 60000 },
            optShape: { countKeys: ['ver', 'timeout'] },
        }], { recordTimer: true })
        let x = r.list[0]
        assert.equal(x.outcome, 'resolve', JSON.stringify(x.value))
        assert.deepEqual(x.inputReads, { mode: 1, account: 1, password: 1, ldappath: 1 })
        assert.deepEqual(x.optReads, { ver: 1, timeout: 1 })
        let { '__System:OutputFilename': fnOut, ...sent } = x.value
        assert.deepEqual(sent, { ...base(), mode: 'listUsers' })
        assert.ok(fnOut)
        assert.deepEqual(x.timers.filter((t) => t.file === 'connLDAP.net4.8.exe'), [{ file: 'connLDAP.net4.8.exe', delay: 60000 }])
        //opt 之兩鍵皆於入口讀取(規則帳本 RB18), 以 ver 拒絕者亦同
        let r2 = runCalls('read-entry', [{ input: base(), opt: { ver: '9', timeout: 60000 }, optShape: { countKeys: ['ver', 'timeout'] } }])
        assert.deepEqual(badReject('ver', r2.list[0], msgVer), [])
        assert.deepEqual(r2.list[0].optReads, { ver: 1, timeout: 1 })
    })

    it('opt 非一般物件, 或其鍵為繼承、無法讀取者 → 視為未給(ver 為 4.8, 不設限)', function() {
        //沙箱之組只有 4.8, 採用 4.5 者會被拒絕; 計時器之延遲即採用之逾時
        let o = { ver: '4.5', timeout: 60000 }
        let rows = [
            ['null', { opt: null }],
            ['數字', { opt: 5 }],
            ['字串', { opt: '4.5' }],
            ['Map', { opt: { $special: 'map' } }],
            ['已撤銷之 Proxy', { opt: { $special: 'revokedProxy' } }],
            ['陣列另掛各鍵', { opt: o, optShape: { kind: 'array' } }],
            ['類別實例', { opt: o, optShape: { kind: 'class' } }],
            ['全部鍵皆為繼承', { opt: o, optShape: { kind: 'inherit' } }],
            ['Object.prototype 上之同名鍵', { opt: {}, proto: { ver: '4.5' } }],
            ['ver 與 timeout 讀取即拋錯', { opt: {}, optShape: { throwKeys: ['ver', 'timeout'] } }],
            ['ver 為非字串', { opt: { ver: 4.5 } }],
            ['ver 為空字串', { opt: { ver: '' } }],
        ]
        let r = runCalls('opt-kind', rows.map((x) => ({ input: base(), ...x[1] })), { recordTimer: true })
        let bad = rows.flatMap((x, i) => {
            let t = r.list[i].timers.filter((v) => v.file === 'connLDAP.net4.8.exe').map((v) => v.delay)
            return r.list[i].outcome === 'resolve' && t.length === 1 && t[0] === max && r.list[i].logs.length === 0 ? [] : [`${x[0]}: ${r.list[i].outcome} ${JSON.stringify(r.list[i].value)} ${JSON.stringify(t)}`]
        })
        assert.deepEqual(bad, [])
        //對照: 同一組鍵值以一般物件給者確會採用
        let r2 = runCalls('opt-plain', [{ input: base(), opt: o }])
        assert.deepEqual(badReject('一般物件', r2.list[0], 'connLDAP.net4.5.exe is not in the bundle of connLDAP'), [])
    })

    it('opt.ver: 清單內各版本各用其執行檔, 清單外之非空字串以固定字串拒絕', function() {
        let rows = [
            ['4.5', 'connLDAP.net4.5.exe is not in the bundle of connLDAP'],
            ['4.6', 'connLDAP.net4.6.exe is not in the bundle of connLDAP'],
            ['4.7.2', 'connLDAP.net4.7.2.exe is not in the bundle of connLDAP'],
            ['4.7', msgVer],
            ['4.9', msgVer],
            [' 4.8', msgVer],
            ['../4.8', msgVer],
        ]
        let r = runCalls('opt-ver', rows.map((x) => ({ input: base(), opt: { ver: x[0] } })))
        assert.deepEqual(rows.flatMap((x, i) => badReject(x[0], r.list[i], x[1])), [])
        assert.equal(r.stubPid, null)
    })

    it('opt.debug 為 true → 非預期之值與未知之鍵各警告一次, 警告只含鍵名與固定說明; 結果不受影響', function() {
        let opt = { ver: 4.5, timeout: 'abc', tiemout: pw, debug: true }
        let r = runCalls('opt-debug', [
            { input: base(), opt, funLog: true },
            { input: base(), opt, funLog: true },
        ])
        assert.deepEqual(r.list.map((x) => x.outcome), ['resolve', 'resolve'])
        assert.deepEqual(r.list[0].warns, [
            { msg: '[w-ldap WLdap] invalid opt.tiemout: unknown option, ignored', info: { fn: 'w-ldap WLdap', reason: 'unknown', key: 'tiemout' } },
            { msg: '[w-ldap WLdap] invalid opt.ver: must be a non-empty string, using default 4.8', info: { fn: 'w-ldap WLdap', reason: 'invalid', key: 'ver' } },
            { msg: '[w-ldap WLdap] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 2147483647', info: { fn: 'w-ldap WLdap', reason: 'invalid', key: 'timeout' } },
        ])
        assert.deepEqual(r.list[0].logs, [])
        assert.deepEqual(r.list[1].warns, [])
    })

    it('opt.debug 為 true → 未知之鍵只有短識別字(至多 32 字元)者帶鍵名, 其餘合為一則而不帶鍵名', function() {
        let k32 = `$${'k'.repeat(31)}`
        let opt = { 'time-out': 1, 'bad key': 2, '1st': 3, [`${k32}k`]: 4, '逾時': 5, [k32]: 6, 'debug': true }
        let r = runCalls('opt-debug-names', [{ input: base(), opt, funLog: true }])
        assert.equal(r.list[0].outcome, 'resolve', JSON.stringify(r.list[0].value))
        let of = (s) => r.list[0].warns.filter((x) => x.info.key === s).map((x) => x.msg)
        assert.equal(r.list[0].warns.length, 2)
        assert.deepEqual(of(''), ['[w-ldap WLdap] invalid opt: unknown option, ignored'])
        assert.deepEqual(of(k32), [`[w-ldap WLdap] invalid opt.${k32}: unknown option, ignored`])
    })

    it('opt.debug 為 true 而未給 opt.funLog → 警告寫 console; opt.debug 非恰為 true 或給有效值 → 不警告', function() {
        let r = runCalls('opt-debug-console', [
            { input: base(), opt: { timeout: 0 } },
            { input: base(), opt: { timeout: 0, debug: 'true' }, funLog: true },
            { input: base(), opt: { ver: '4.8', timeout: 60000, debug: true }, funLog: true },
            { input: base(), opt: { timeout: 0, debug: true } },
        ])
        assert.deepEqual(r.list.map((x) => x.outcome), ['resolve', 'resolve', 'resolve', 'resolve'])
        assert.deepEqual(r.list.map((x) => x.warns), [[], [], [], []])
        assert.deepEqual(r.list.slice(0, 3).map((x) => x.logs), [[], [], []])
        assert.equal(r.list[3].logs.length, 1)
        assert.ok(r.list[3].logs[0].startsWith('[w-ldap WLdap] invalid opt.timeout: must be an integer from 1 to 2147483647, using default 2147483647'), r.list[3].logs[0])
    })

    it('input 之 debug 與 funLog 不作設定用: 不讀取、不警告, 也不交給 exe', function() {
        let r = runCalls('input-debug', [{ input: { ...base(), debug: true, funLog: 1, tiemout: 1 }, inputShape: { countKeys: ['debug', 'funLog', 'tiemout'] } }])
        assert.equal(r.list[0].outcome, 'resolve', JSON.stringify(r.list[0].value))
        assert.deepEqual(r.list[0].inputReads, { debug: 0, funLog: 0, tiemout: 0 })
        assert.deepEqual(r.list[0].logs, [])
        assert.deepEqual(Object.keys(r.list[0].value).sort(), ['__System:OutputFilename', 'account', 'ldappath', 'mode', 'password'])
    })

})

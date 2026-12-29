import assert from 'assert/strict'
import path from 'path'
import cp from 'child_process'
import { pathToFileURL } from 'url'
import judgeResult from '../src/judgeResult.mjs'
import h from './tools/wldapHarness.mjs'


//斷言之依據: judgeResult 之 JSDoc 與 README〈Integers in the result〉(超出安全整數範圍之整數為原文字串, 範圍內之整數、小數與指數寫法為數字), 及內容須為嚴格之 UTF-8


let execOk = { ok: true, code: 0, error: '', stdout: '', stderr: '' }
let judgeBuf = (b) => judgeResult({ exec: execOk, timeoutMs: 1000, file: { state: 'read', text: b.toString('base64') } })
let judgeStr = (s) => judgeBuf(Buffer.from(s, 'utf8'))
let pre = 'invalid output from connLDAP: '


//valueOf, 單一數字原文 token 經判定後之值
let valueOf = (token) => {
    let r = judgeStr(`{"success":{"v":[${token}]}}`)
    assert.equal(r.state, 'success', token)
    return r.msg.v[0]
}


describe('unit-judgeResultValue', function() {

    describe('整數之型別', function() {

        it('超出 ±9007199254740991 之整數 → 原文字串', function() {
            for (let token of [
                '9007199254740992', '-9007199254740992', //恰超出界線
                '9007199254740993', '-9007199254740993',
                '9223372036854775807', '-9223372036854775808', //64 位元整數之上下界
                '133800000000000001',
                `1${'0'.repeat(400)}`, `-1${'0'.repeat(400)}`, //超過數字可表示之範圍
            ]) {
                assert.equal(valueOf(token), token)
            }
        })

        it('範圍內之整數、小數與指數寫法 → 與 JSON.parse 相同之數字', function() {
            for (let token of ['0', '-0', '1', '-1', '512', '9007199254740991', '-9007199254740991', '-36288000000000', '1.5', '-0.25', '1.0', '9223372036854775807.0', '9223372036854775807.5', '1e3', '1E+20', '1e20', '-1e20', '9007199254740993e0', '1e-7', '5e-324', '1e400', '-1e400']) {
                let v = valueOf(token)
                assert.equal(typeof v, 'number', token)
                assert.ok(Object.is(v, JSON.parse(token)), token)
            }
        })

        it('任何深度之整數皆同, 鍵與字串內之數字不受影響', function() {
            let r = judgeStr('{"success":[{"Path":"9223372036854775807","Properties":{"9223372036854775807":[1,9223372036854775807,[[-9223372036854775808]]],"n":9007199254740992,"s":["133800000000000001"],"z":null,"b":true}}]}')
            assert.deepEqual(r, { state: 'success', msg: [{ Path: '9223372036854775807', Properties: { '9223372036854775807': [1, '9223372036854775807', [['-9223372036854775808']]], 'n': '9007199254740992', 's': ['133800000000000001'], 'z': null, 'b': true } }] })
        })

        it('success 本身為超出範圍之整數 → 原文字串', function() {
            assert.deepEqual(judgeStr('{"success":9223372036854775807}'), { state: 'success', msg: '9223372036854775807' })
        })

        it('隨機 JSON(固定種子)與標準解析逐值相同, 只有超出範圍之整數改為原文字串', function() {
            //rnd, 固定種子之線性同餘亂數
            let seed = 20261230
            let rnd = (n) => {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
                return Math.floor(seed / 4294967296 * n)
            }
            let digits = (n) => {
                let s = String(1 + rnd(9))
                while (s.length < n) {
                    s += String(rnd(10))
                }
                return s
            }
            let count = { big: 0, safe: 0, other: 0 }

            //gen, 產生 [JSON 原文, 應得之值]; 整數之應得值由 BigInt 獨立判定, 不經被測之判定式
            let gen = (depth) => {
                let kind = rnd(depth > 0 ? 8 : 6)
                if (kind <= 1) {
                    let s = `${rnd(2) ? '-' : ''}${kind === 0 ? digits(14 + rnd(8)) : digits(1 + rnd(16))}`
                    let b = BigInt(s)
                    let big = b > 9007199254740991n || b < -9007199254740991n
                    count[big ? 'big' : 'safe']++
                    return [s, big ? s : Number(b)]
                }
                if (kind === 2) {
                    count.other++
                    let s = `${rnd(2) ? '-' : ''}${digits(1 + rnd(18))}${rnd(2) ? `.${digits(1 + rnd(5))}` : `e${rnd(2) ? '-' : ''}${rnd(30)}`}`
                    return [s, Number(s)]
                }
                if (kind === 3) {
                    let s = [`${digits(19)}`, '中文\n"引號"\\', '', '\uFEFF😀'][rnd(4)]
                    return [JSON.stringify(s), s]
                }
                if (kind === 4) {
                    let v = [null, true, false][rnd(3)]
                    return [String(v), v]
                }
                if (kind === 5) {
                    return rnd(2) ? ['[]', []] : ['{}', {}]
                }
                let xs = Array.from({ length: 1 + rnd(5) }, () => gen(depth - 1))
                if (kind === 6) {
                    return [`[${xs.map((x) => x[0]).join(rnd(2) ? ',' : ' ,\n ')}]`, xs.map((x) => x[1])]
                }
                return [`{${xs.map((x, i) => `"k${i}": ${x[0]}`).join(',')}}`, Object.fromEntries(xs.map((x, i) => [`k${i}`, x[1]]))]
            }

            //diffs, 走訪標準解析與被測結果, 收集[標準之值, 被測之值]不同者
            let diffs = (a, b, out) => {
                if (a !== null && typeof a === 'object') {
                    assert.deepEqual(Object.keys(a), Object.keys(b))
                    Object.keys(a).forEach((k) => diffs(a[k], b[k], out))
                }
                else if (!Object.is(a, b)) {
                    out.push([a, b])
                }
                return out
            }

            for (let i = 0; i < 3000; i++) {
                let [s, v] = gen(4)
                let r = judgeStr(`{"success":[${s}]}`)
                assert.deepEqual(r, { state: 'success', msg: [v] }, s)
                for (let [a, b] of diffs(JSON.parse(`[${s}]`), r.msg, [])) {
                    assert.ok(typeof a === 'number' && !Number.isSafeInteger(a) && typeof b === 'string' && Number(b) === a, s)
                }
            }

            //前提: 三類數字皆確有產生
            assert.ok(count.big > 500 && count.safe > 500 && count.other > 500, JSON.stringify(count))
        })

    })

    describe('內容之編碼', function() {

        it('非有效之 UTF-8 → not utf-8 text, 不以替代字元帶過', function() {
            let wrap = (bytes) => Buffer.concat([Buffer.from('{"success":{"a":"', 'utf8'), Buffer.from(bytes), Buffer.from('"}}', 'utf8')])
            let rows = [
                ['孤立之後續位元組', [0x80]],
                ['過長編碼', [0xc0, 0xaf]],
                ['代理區碼點', [0xed, 0xa0, 0x80]],
                ['超出 U+10FFFF', [0xf4, 0x90, 0x80, 0x80]],
                ['序列中斷', [0xe4, 0xb8]],
            ]
            for (let [name, bytes] of rows) {
                assert.deepEqual(judgeBuf(wrap(bytes)), { state: 'error', msg: `${pre}not utf-8 text` }, name)
            }
            assert.deepEqual(judgeBuf(wrap([0xe4, 0xb8, 0xad, 0xf0, 0x9f, 0x98, 0x80])), { state: 'success', msg: { a: '中😀' } })
        })

        it('base64 之內容以 BOM 開頭 → not json(BOM 只許在 base64 文字之前後)', function() {
            assert.deepEqual(judgeStr('\uFEFF{"success":1}'), { state: 'error', msg: `${pre}not json` })
        })

        it('各長度(含需補位者)之內容皆完整還原', function() {
            for (let n = 0; n < 40; n++) {
                let a = '中a😀'.repeat(n).slice(0, n * 2)
                a = a.isWellFormed() ? a : a.slice(0, -1)
                assert.deepEqual(judgeStr(JSON.stringify({ success: { a } })), { state: 'success', msg: { a } }, `${n}`)
            }
        })

        it('10 MB 之內容:記憶體增加量在內容之 12 倍以內', function() {
            //於子行程量測最大常駐記憶體之增加量, 不受同行程之其他案影響
            let code = `
import judgeResult from ${JSON.stringify(pathToFileURL(path.join(h.fdRepo, 'src', 'judgeResult.mjs')).href)}
let mb = 10
let text = Buffer.concat([Buffer.from('{"success":{"n":9223372036854775807,"a":"'), Buffer.alloc(mb * 1024 * 1024, 'abcdefgh'), Buffer.from('"}}')]).toString('base64')
let rss = () => process.resourceUsage().maxRSS / 1024
let r0 = rss()
let r = judgeResult({ exec: { ok: true }, timeoutMs: 1, file: { state: 'read', text } })
console.log(JSON.stringify({ state: r.state, n: r.msg.n, len: r.msg.a.length, times: (rss() - r0) / mb }))
`
            let r = cp.spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: h.fdRepo, encoding: 'utf8', timeout: 120000, windowsHide: true })
            assert.equal(r.status, 0, r.stderr)
            let o = JSON.parse(r.stdout)
            assert.deepEqual([o.state, o.n, o.len], ['success', '9223372036854775807', 10 * 1024 * 1024])
            assert.ok(o.times < 12, `${o.times}`)
        })

    })

})

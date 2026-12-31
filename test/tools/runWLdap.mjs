// unit-WLdap 系列測試之子行程入口: 於沙箱 cwd 載入 WLdap 並呼叫, 以一行 RESULT <json> 回報結局
// 用法: node runWLdap.mjs <WLdap.mjs 路徑> <case.json 路徑>
// case.json: input、opt、freeze、seal、extra('bigint'|'circular')、fakePlatform、parallel(並發次數)、
//   optList(依序以各 opt 呼叫一次, 每次回報結局與 exe 之計時器)、recordTimer(記錄啟動 exe 後緊接之 setTimeout 延遲, 即 execCli 實際採用之逾時毫秒)
//   calls(依序呼叫, 各項為 { input, inputShape, opt, optShape, proto, funLog, stale }):
//     inputShape、optShape 為 { kind, throwKeys, countKeys }: kind 為 'inherit'(全部鍵皆為繼承)、'class'(類別實例)、'nullProto'(無原型)、'array'(陣列另掛各鍵)、'tagged'(一般物件另掛 Symbol.toStringTag); throwKeys 之鍵改為讀取即拋錯; countKeys 之鍵改為計次之存取器(回傳原值)
//     proto 為呼叫當下另掛於 Object.prototype 之鍵值(同步讀取結束即移除); funLog 為 true 時以記錄用函數為 opt.funLog; stale 為呼叫前先建立之檔(最後修改於 48 小時前)
//   readFail({ code, times }: 讀取輸出檔之前 times 次改為拋出該代碼之錯誤)、cleanFail('readdir'|'unlink': fs.promises 之該函數改為拒絕)、cleanSlow(fs.promises.readdir 延後之毫秒)、
//   chdirTo(呼叫後立即切換工作目錄)、slowMirror({ fd, ms }: 於 127.0.0.1 起一個每次請求延遲 ms 之鏡像並設為 W_BIN_MIRROR)
//   recordOrder(記錄遺留檔刪除完成與啟動子行程之先後)
//   input、opt 內 JSON 無法承載之值以 { $special: <special 之鍵> } 表示
// 結果另含 outReads(讀取輸出檔之次數)、waits(讀取輸出檔失敗後所設計時器之毫秒)、mirrorHits(慢鏡像回應檔案之次數)、order(recordOrder 之紀錄)
import fs from 'fs'
import path from 'path'
import util from 'util'
import http from 'http'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import { pathToFileURL } from 'url'


let [modulePath, fpCase] = process.argv.slice(2)
let c = JSON.parse(fs.readFileSync(fpCase, 'utf8'))

//攔截主控台輸出, 供斷言函式庫不寫 console
let logs = []
for (let k of ['log', 'error', 'warn', 'info']) {
    console[k] = (...args) => {
        logs.push(util.format(...args))
    }
}

//fakePlatform, 模擬非 Windows
if (c.fakePlatform) {
    Object.defineProperty(process, 'platform', { value: c.fakePlatform })
}

//recordTimer, 包 child_process.spawn 與全域 setTimeout: 每次 spawn 後第一個 setTimeout 之延遲即 execCli 起子行程後設定之逾時計時器(其間無他計時器), 記為 { file, delay }
//  須在載入 WLdap 之前包好(並同步 ESM 具名匯出), 使 execCli 之 import { spawn } 取得包裝後之函數
let timers = []
if (c.recordTimer) {
    let armed = null
    let origSpawn = cp.spawn
    let origSetTimeout = globalThis.setTimeout
    cp.spawn = function(...args) {
        armed = path.basename(String(args[0]))
        try {
            return origSpawn.apply(this, args)
        }
        catch (err) {
            //spawn 同步失敗時 execCli 不設逾時計時器, 不留著 armed 使其後之計時器被誤記
            armed = null
            throw err
        }
    }
    syncBuiltinESMExports()
    globalThis.setTimeout = function(fn, ms, ...rest) {
        if (armed !== null) {
            timers.push({ file: armed, delay: ms })
            armed = null
        }
        return origSetTimeout.call(this, fn, ms, ...rest)
    }
}

//outReads, waits: 包 fs.readFileSync 計輸出檔(檔名為 _ 加選配之 wldap_ 加 32 碼)之讀取次數, readFail 時使前幾次失敗並記錄其後所設計時器之毫秒
let outReads = 0
let waits = []
let origReadFileSync = fs.readFileSync
fs.readFileSync = function(fp, ...rest) {
    if (/^_(wldap_)?[0-9A-Za-z]{32}$/.test(path.basename(String(fp)))) {
        outReads++
        if (c.readFail && outReads <= c.readFail.times) {
            throw Object.assign(new Error(`${c.readFail.code}: injected`), { code: c.readFail.code })
        }
    }
    return origReadFileSync.call(this, fp, ...rest)
}
if (c.readFail) {
    let origSetTimeout = globalThis.setTimeout
    globalThis.setTimeout = function(fn, ms, ...rest) {
        if (outReads > 0) {
            waits.push(ms)
        }
        return origSetTimeout.call(this, fn, ms, ...rest)
    }
}

//cleanFail, 使清除遺留檔之步驟失敗
if (c.cleanFail) {
    fs.promises[c.cleanFail] = async () => {
        throw Object.assign(new Error('EPERM: injected'), { code: 'EPERM' })
    }
}

//cleanSlow, 使清除遺留檔之列舉延後
if (c.cleanSlow) {
    let origReaddir = fs.promises.readdir
    fs.promises.readdir = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, c.cleanSlow))
        return await origReaddir(...args)
    }
}

//recordOrder, 依發生先後記錄: 遺留檔刪除完成('unlink <檔名>', 只記本套件之輸出檔名)與啟動子行程('spawn <檔名>')
//  須在載入 WLdap 之前包好(並同步 ESM 具名匯出), 使 execCli 之 import { spawn } 取得包裝後之函數
let order = []
if (c.recordOrder) {
    let origUnlink = fs.promises.unlink
    fs.promises.unlink = async (...args) => {
        let r = await origUnlink(...args)
        let fn = path.basename(String(args[0]))
        if (fn.startsWith('_wldap_')) {
            order.push(`unlink ${fn}`)
        }
        return r
    }
    let origSpawn = cp.spawn
    cp.spawn = function(...args) {
        order.push(`spawn ${path.basename(String(args[0]))}`)
        return origSpawn.apply(this, args)
    }
    syncBuiltinESMExports()
}

//slowMirror, 只聽 127.0.0.1
let mirrorHits = 0
let srv = null
if (c.slowMirror) {
    srv = http.createServer((req, res) => {
        setTimeout(() => {
            let fp = path.join(c.slowMirror.fd, ...new URL(req.url, 'http://127.0.0.1').pathname.split('/').filter(Boolean).map(decodeURIComponent))
            if (!fs.existsSync(fp)) {
                res.writeHead(404)
                res.end()
                return
            }
            let b = origReadFileSync(fp)
            mirrorHits++
            res.writeHead(200, { 'content-length': b.length })
            res.end(b)
        }, c.slowMirror.ms)
    })
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
    process.env.W_BIN_MIRROR = `http://127.0.0.1:${srv.address().port}`
}

//decode, 還原以 $special 標記之值
let special = {
    'undefined': () => undefined,
    'Infinity': () => Infinity,
    '-Infinity': () => -Infinity,
    'NaN': () => NaN,
    // eslint-disable-next-line no-new-wrappers
    'wrapNumber': () => new Number(5), //包裝物件即為測試之輸入
    // eslint-disable-next-line no-new-wrappers
    'wrapString': () => new String('abc'), //同上
    'bigint': () => 5n,
    'map': () => new Map([['ver', '4.5'], ['mode', 'logIn']]),
    'revokedProxy': () => {
        let r = Proxy.revocable({}, {})
        r.revoke()
        return r.proxy
    },
}
let decode = (v) => {
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && typeof v.$special === 'string') {
        return special[v.$special]()
    }
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decode(x)]))
    }
    return v
}

//shape, 依規格把物件改為指定之形狀, reads 為各存取器被讀之次數
class Settings {}
let shape = (v, spec, reads) => {
    let o = decode(v)
    if (!spec) {
        return o
    }
    if (spec.kind === 'inherit') {
        o = Object.create(o)
    }
    else if (spec.kind === 'class') {
        o = Object.assign(new Settings(), o)
    }
    else if (spec.kind === 'nullProto') {
        o = Object.assign(Object.create(null), o)
    }
    else if (spec.kind === 'array') {
        o = Object.assign([], o)
    }
    else if (spec.kind === 'tagged') {
        Object.defineProperty(o, Symbol.toStringTag, { value: 'Settings' })
    }
    let define = (k, fn) => {
        reads[k] = 0
        Object.defineProperty(o, k, {
            enumerable: true,
            configurable: true,
            get() {
                reads[k]++
                return fn()
            },
        })
    }
    for (let k of spec.throwKeys || []) {
        define(k, () => {
            throw new Error(`getter-${k}`)
        })
    }
    for (let k of spec.countKeys || []) {
        let x = o[k]
        define(k, () => x)
    }
    return o
}

let WLdap = (await import(pathToFileURL(modulePath).href)).default

//call, 呼叫一次並把結局轉為可序列化之物件; afterSync 於同步部分結束後立即執行
let call = async (input, opt, afterSync = () => {}) => {
    let outcome
    let value
    try {
        let pm = WLdap(input, opt)
        afterSync()
        value = await pm
        outcome = 'resolve'
    }
    catch (err) {
        value = err
        outcome = 'reject'
    }
    return {
        outcome,
        valueType: value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value,
        isError: value instanceof Error,
        value: value instanceof Error ? { name: value.name, code: value.code, message: value.message } : value,
    }
}

let r = {}
if (c.parallel) {
    //並發多次, 每次帳密不同
    let inputs = []
    for (let i = 0; i < c.parallel; i++) {
        inputs.push({ ...c.input, account: `user-${i}`, password: `pw-${i}` })
    }
    r.parallel = await Promise.all(inputs.map((inp) => call(inp, decode(c.opt || {}))))
}
else if (c.optList) {
    //依序以各 opt 呼叫一次(同一沙箱、同一行程), 每次附該次呼叫記錄到之計時器
    r.list = []
    for (let o of c.optList) {
        timers.length = 0
        let x = await call({ ...c.input }, decode(o))
        x.timers = timers.slice()
        r.list.push(x)
    }
}
else if (c.calls) {
    //依序以各項之 input 與 opt 呼叫一次(同一沙箱、同一行程)
    r.list = []
    for (let s of c.calls) {
        if (s.stale) {
            let t = new Date(Date.now() - 48 * 3600 * 1000)
            fs.writeFileSync(s.stale, 'stale', 'utf8')
            fs.utimesSync(s.stale, t, t)
        }
        let inputReads = {}
        let optReads = {}
        let warns = []
        let input = shape(s.input, s.inputShape, inputReads)
        let opt = shape('opt' in s ? s.opt : {}, s.optShape, optReads)
        if (s.funLog) {
            opt.funLog = (msg, info) => {
                warns.push({ msg, info })
            }
        }
        for (let k of Object.keys(s.proto || {})) {
            //繼承之同名鍵即為測試之輸入, 同步讀取結束即移除
            // eslint-disable-next-line no-extend-native
            Object.defineProperty(Object.prototype, k, { value: s.proto[k], configurable: true, enumerable: false, writable: true })
        }
        timers.length = 0
        logs.length = 0
        let x = await call(input, opt, () => {
            for (let k of Object.keys(s.proto || {})) {
                delete Object.prototype[k]
            }
        })
        r.list.push({ ...x, inputReads, optReads, warns, logs: logs.slice(), timers: timers.slice() })
    }
}
else {
    let input = c.input
    if (c.extra === 'bigint') {
        input.extra = 10n
    }
    if (c.extra === 'circular') {
        let o = {}
        o.self = o
        input.extra = o
    }
    //snapshot, 呼叫前後之鍵與值(物件與 BigInt 以標記代之)
    let snapshot = () => Object.keys(input).map((k) => {
        let v = input[k]
        if (typeof v === 'bigint') {
            v = `${v}n`
        }
        else if (v !== null && typeof v === 'object') {
            v = '[object]'
        }
        return [k, v]
    })
    if (c.freeze) {
        Object.freeze(input)
    }
    if (c.seal) {
        Object.seal(input)
    }
    r.before = snapshot()
    Object.assign(r, await call(input, decode(c.opt || {}), () => {
        if (c.chdirTo) {
            process.chdir(c.chdirTo)
        }
    }))
    r.after = snapshot()
}
if (srv) {
    srv.closeAllConnections()
    srv.close()
}
r.logs = logs
r.outReads = outReads
r.waits = waits
r.mirrorHits = mirrorHits
r.order = order
process.stdout.write('RESULT ' + JSON.stringify(r) + '\n')

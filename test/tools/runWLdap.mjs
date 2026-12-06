// unit-WLdap 測試之子行程入口: 於沙箱 cwd 載入 WLdap 並呼叫, 以一行 RESULT <json> 回報結局
// 用法: node runWLdap.mjs <WLdap.mjs 路徑> <case.json 路徑>
// case.json: input、opt、freeze、seal、extra('bigint'|'circular')、fakePlatform、parallel(並發次數)、
//   optList(依序以各 opt 呼叫一次, 每次回報結局與 exe 之計時器)、recordTimer(記錄啟動 exe 後緊接之 setTimeout 延遲, 即 execCli 實際採用之逾時毫秒)
//   opt 內 JSON 無法承載之值以 { $special: 'Infinity' | '-Infinity' | 'NaN' | 'wrapNumber' | 'bigint' } 表示
import fs from 'fs'
import path from 'path'
import util from 'util'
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

//decode, 還原 opt 內以 $special 標記之值
let special = {
    'Infinity': () => Infinity,
    '-Infinity': () => -Infinity,
    'NaN': () => NaN,
    // eslint-disable-next-line no-new-wrappers
    'wrapNumber': () => new Number(5), //包裝物件即為測試之輸入
    'bigint': () => 5n,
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

let WLdap = (await import(pathToFileURL(modulePath).href)).default

//call, 呼叫一次並把結局轉為可序列化之物件
let call = async (input, opt) => {
    let outcome
    let value
    try {
        value = await WLdap(input, opt)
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
    Object.assign(r, await call(input, decode(c.opt || {})))
    r.after = snapshot()
}
r.logs = logs
process.stdout.write('RESULT ' + JSON.stringify(r) + '\n')

import get from 'lodash-es/get.js'
import isestr from 'wsemi/src/isestr.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import b642str from 'wsemi/src/b642str.mjs'


let msgNoFile = 'connLDAP exited without output file'
let msgEmptyError = 'connLDAP reported an empty error'
let preInvalid = 'invalid output from connLDAP: '


//keepBigInt, JSON.parse之還原函數: 超出安全整數範圍(±9007199254740991)之整數改以原文字串回傳(AD之64位元整數屬性如accountExpires, 轉為數字會改變其值), 範圍內之整數、小數與指數寫法維持JSON.parse之值
//  原文取自第三引數之source(只有原始值才有; Node.js 24與26實測可用)
//  不用wsemi之j2o(opt.useUnsafeIntText): 兩者只在巢狀約2000層以上之JSON結果不同(此處為not json, j2o解析成功), 其餘相同
function keepBigInt(k, v, ctx) {
    if (typeof v === 'number' && !Number.isSafeInteger(v) && /^-?\d+$/.test(ctx.source)) {
        return ctx.source
    }
    return v
}


//judgeExec, 判定執行器結果, 失敗回拒絕訊息, 成功回null
function judgeExec(exec, timeoutMs) {

    //ok
    if (get(exec, 'ok') === true) {
        return null
    }

    //error, code
    let error = String(get(exec, 'error', '') || '')
    let code = get(exec, 'code', null)

    //detail, exe之輸出, 無輸出時以執行器訊息補足
    let detail = [get(exec, 'stderr', ''), get(exec, 'stdout', '')]
        .map((s) => String(s || '').trim())
        .filter((s) => s !== '')
        .join('\n')
    if (detail === '') {
        detail = error
    }

    //timeout
    if (error.indexOf('TIMEOUT') === 0) {
        return `timeout[${timeoutMs}ms]:\n${detail}`
    }

    //code, 離開碼非0
    if (code !== null && code !== undefined) {
        return `code[${code}]:\n${detail}`
    }

    //signal, 被訊號終止
    let ms = error.match(/^Signal: (\S+)/)
    if (ms) {
        return `code[${ms[1]}]:\n${detail}`
    }

    //spawn, 啟動失敗, 執行器訊息格式為'<code>: <message>', 不含呼叫參數
    let m = error.match(/^([A-Z0-9_]+): ([\s\S]*)$/)
    if (m) {
        return `spawn[${m[1]}]: ${m[2]}`
    }
    return `spawn[UNKNOWN]: ${error}`
}


//judgeFile, 判定輸出檔, 回傳結果物件
function judgeFile(file) {
    let rErr = (msg) => {
        return { state: 'error', msg }
    }

    //state
    let state = get(file, 'state')
    if (state === 'missing') {
        return rErr(msgNoFile)
    }
    if (state !== 'read') {
        return rErr(`${preInvalid}unreadable(${get(file, 'msg', '')})`)
    }

    //text, 去前後空白(exe以UTF-8含BOM寫檔, 讀入後開頭帶U+FEFF; trim依規格視U+FEFF為空白, 一併去除, 不需另剝)
    let text = get(file, 'text')
    text = String(isestr(text) ? text : '').trim()
    if (text === '') {
        return rErr(`${preInvalid}empty`)
    }

    //base64
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) {
        return rErr(`${preInvalid}not base64`)
    }

    //str, 解base64並以嚴格之UTF-8解碼, 不合者不以替代字元帶過; b642str不驗證base64格式, 故須先經上列檢查
    let rs = b642str(text, { returnWithStateAndMsg: true })
    if (rs.state !== 'success') {
        return rErr(`${preInvalid}not utf-8 text`)
    }

    //output
    let output = null
    try {
        output = JSON.parse(rs.msg, keepBigInt)
    }
    catch (err) {
        return rErr(`${preInvalid}not json`)
    }
    if (!isobj(output)) {
        return rErr(`${preInvalid}not an object`)
    }

    //hasOwn, 只認自有鍵
    let hasOwn = (k) => {
        return Object.prototype.hasOwnProperty.call(output, k)
    }

    //error
    if (hasOwn('error')) {
        let err = output.error
        if (!isstr(err)) {
            return rErr(`${preInvalid}error is not a string`)
        }
        if (err === '') {
            return rErr(msgEmptyError)
        }
        return rErr(err)
    }

    //success, 值為falsy時(如logIn綁定成功但查無帳號條目之null)回傳整個output
    if (hasOwn('success')) {
        return { state: 'success', msg: get(output, 'success') || output }
    }

    return rErr(`${preInvalid}no success or error`)
}


/**
 * 判定一次connLDAP呼叫之結局，失敗關閉：只有exe正常結束、輸出檔存在且可解為具自有鍵success之物件時才判為成功，其餘一律判為錯誤並給錯誤訊息字串
 *
 * 判定順序(先命中者決定結局)：exe啟動失敗、逾時、非0離開碼、輸出檔不存在、輸出檔讀取失敗或內容不合格式、具error鍵、具success鍵、兩鍵皆無
 *
 * 輸出內容之整數超出安全整數範圍(-9007199254740991至9007199254740991)者以原文字串回傳，範圍內之整數、小數與指數寫法為數字
 *
 * @ignore
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Object} [opt.exec={}] 輸入執行器結果物件，格式同wsemi之execCli回傳：ok、code、error、stdout、stderr
 * @param {Number} [opt.timeoutMs=null] 輸入執行器之逾時毫秒數，僅用於組逾時訊息
 * @param {Object} [opt.file={}] 輸入輸出檔讀取結果物件，state為'missing'代表不存在，'unreadable'代表存在但讀取失敗(msg為原因)，'read'代表已讀取(text為內容)；exe未正常結束者不讀輸出檔，可給null
 * @returns {Object} 回傳結果物件，state為'success'時msg為resolve值：success之值，該值為falsy時為整個輸出物件；state為'error'時msg為拒絕訊息字串：exe啟動失敗為'spawn[<code>]: <message>'，逾時為'timeout[<ms>ms]:\n<exe輸出>'，非0離開碼為'code[<N>]:\n<exe輸出>'，輸出檔不存在為'connLDAP exited without output file'，內容不合格式為'invalid output from connLDAP: <原因>'，error為空字串為'connLDAP reported an empty error'，其餘為exe回報之error原文
 * @example
 * let r = judgeResult({ exec: { ok: true, code: 0, error: '', stdout: '', stderr: '' }, timeoutMs: 1000, file: { state: 'missing' } })
 * // => { state: 'error', msg: 'connLDAP exited without output file' }
 */
function judgeResult(opt = {}) {

    //exec
    let msgExec = judgeExec(get(opt, 'exec', {}), get(opt, 'timeoutMs', null))
    if (msgExec !== null) {
        return { state: 'error', msg: msgExec }
    }

    //file
    return judgeFile(get(opt, 'file', {}))
}


export default judgeResult

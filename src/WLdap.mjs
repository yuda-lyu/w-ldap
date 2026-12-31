import os from 'os'
import fs from 'fs'
import path from 'path'
import process from 'process'
import get from 'lodash-es/get.js'
import genID from 'wsemi/src/genID.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isPlainObj from 'wsemi/src/isPlainObj.mjs'
import arrHas from 'wsemi/src/arrHas.mjs'
import str2b64 from 'wsemi/src/str2b64.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import pmRetry from 'wsemi/src/pmRetry.mjs'
import execCli from 'wsemi/src/execCli.mjs'
import cleanOutputs from './cleanOutputs.mjs'
import ensureBins from './ensureBins.mjs'
import getOutPlace from './getOutPlace.mjs'
import judgeResult from './judgeResult.mjs'


//timeoutMax, 未給或非預期之opt.timeout所採之逾時毫秒, 取計時器上限(約24.8天)即實質不設限, 使行為與改用execCli前相同; 亦為opt.timeout之有效上限
let timeoutMax = 2147483647


//specTimeout, opt.timeout之有效範圍(1~timeoutMax之整數, 可為數字字串), 與execCli對opt.timeoutMs之判定(iseint之use為'timer'且min為1)相同, 故有效值原樣被execCli採用, 無效值不會被execCli退回其預設120000
let specTimeout = { use: 'timer', min: 1 }


//keysOpt, opt之鍵(另有getOptReader所讀之debug與funLog), 於入口各讀一次
let keysOpt = ['ver', 'timeout']


//codesBusy, 輸出檔暫時被他程序(防毒、索引、備份等)占用時之錯誤代碼, 稍後重讀多可成功
let codesBusy = ['EBUSY', 'EPERM', 'EACCES']


//delaysRead, 輸出檔暫時讀不到時各次重試前之等待毫秒, 合計1750毫秒
let delaysRead = [50, 100, 200, 300, 500, 600]


//cleaned, 本行程是否已清除過遺留之輸出檔(每行程只於第一次呼叫時清除)
let cleaned = false


function isWindows() {
    return process.platform === 'win32'
}


//readOutput, 讀取exe之輸出檔, 不存在與讀取失敗分開回報; 只有暫時被占用者才重試
async function readOutput(fp) {
    try {
        let text = await pmRetry(() => fs.readFileSync(fp, 'utf8'), {
            maxAttempts: delaysRead.length + 1,
            delayMs: (n) => delaysRead[n - 1],
            shouldRetry: (r) => codesBusy.includes(get(r, 'reason.code')),
        })
        return { state: 'read', text }
    }
    catch (err) {
        if (get(err, 'code') === 'ENOENT') {
            return { state: 'missing' }
        }
        return { state: 'unreadable', msg: `${get(err, 'code', '')} ${get(err, 'message', '')}`.trim() }
    }
}


/**
 * 呼叫LDAP服務進行登入或取得使用者清單，係呼叫Net程式呼叫LDAP取得資料，故會有Net Framework版本與作業系統限制
 *
 * 輸入(含帳密)經子程序之stdin交給Net程式，不出現在程序之命令列；只轉交mode、account、password、ldappath，不改動呼叫端之input
 *
 * Net程式(connLDAP.net4.x.exe與其相鄰之Newtonsoft.Json.dll)不隨npm包發布：首次使用時經ensureBins依bin/manifest.json下載、逐檔校驗並整組放入快取，之後自快取取用；環境變數W_BIN_CACHE、W_BIN_MIRROR、W_BIN_OFFLINE見README〈External executables〉。輸出檔寫在作業系統暫存夾(與Net程式不在同一磁碟機或同一網路共用時，寫在Net程式所在之快取夾)，檔名為'_wldap_'加32碼英數字，用畢即刪；前次執行中斷而遺留者，由其後之行程於第一次呼叫時清除(只限同一資料夾內、最後修改逾24小時之一般檔案)
 *
 * @param {Object} input 輸入呼叫資料物件，須為一般物件(陣列、類別實例等以'invalid input'拒絕)，只讀其自有屬性，每鍵只讀一次，無法讀取者同未給；各鍵依mode、account、password、ldappath之序檢測，以第一個未給或無效之鍵之固定字串拒絕，故空物件得mode之字串
 * @param {String} input.mode 輸入呼叫方法字串，可有'logIn'與'listUsers'
 * @param {String} input.account 輸入LDAP帳號字串
 * @param {String} input.password 輸入LDAP帳號之密碼字串
 * @param {String} input.ldappath 輸入LDAP伺服器位址字串，須為非空字串，否則以'invalid input.ldappath'拒絕，不採其他預設位址
 * @param {Object} [opt={}] 輸入設定物件，須為一般物件，只讀其自有屬性，每鍵只讀一次，非一般物件或無法讀取之鍵視為未給，預設{}
 * @param {String} [opt.ver='4.8'] 輸入調用windows程序之Net Framework版本字串，可有'4.5'、'4.6'、'4.7.2'與'4.8'，預設'4.8'
 * @param {Number|String} [opt.timeout] 輸入Net程式執行時間之逾時毫秒數正整數，須為有效整數且介於1至2147483647(可為字串型數字)，逾時將強制結束Net程式並reject；只計Net程式之執行時間，首次使用時取得Net程式(下載、校驗)與其結束後讀取輸出之時間不計入，要避免首次等待者可先呼叫WLdap.ensureBins()；未給或非預期之輸入(含非整數、小於1、超過2147483647、Infinity、'0x10'、包裝物件)視為未給而不設限(實際上限為計時器上限2147483647毫秒，約24.8天，不會退回其他預設逾時)，逾時訊息之毫秒數為轉成數值後之採用值。LDAP伺服器接受連線卻不回應時，Net程式約240秒後自行以錯誤結束
 * @param {Boolean} [opt.debug=false] 輸入是否於opt之鍵非預期或拼錯時輸出警告布林值，須恰為true才生效，警告為固定詞彙(不含輸入值)，同一鍵每個行程只警告一次；未知之鍵只有短識別字(至多32字元之英數字、底線與$，不以數字開頭)者帶鍵名，其餘未知之鍵合為一則而不帶鍵名，預設false
 * @param {Function} [opt.funLog=null] 輸入警告輸出函數，格式為(msg, { fn, reason, key })=>{}，僅opt.debug為true時使用，未給或非函數則用console.warn，預設null
 * @returns {Promise} 回傳Promise。resolve回傳成功資料：logIn為該帳號之LDAP條目，帳密驗證成功但以samaccountname查無該帳號條目時回傳{success:null}；listUsers為使用者條目陣列；條目內之整數超出安全整數範圍(-9007199254740991至9007199254740991)者為十進位字串(如accountexpires之'9223372036854775807'，可用BigInt()轉換)，範圍內者為數字，故同一屬性依其值可為數字或字串，常見屬性見README。reject一律回傳錯誤訊息字串：輸入檢查失敗為說明字串；取得Net程式失敗(首次使用時下載、校驗或離線缺檔)以'ensureBins[錯誤碼]:'開頭(離線缺檔為'ensureBins[E_OFFLINE_MISSING]: '加組名與固定說明，字串不帶路徑與sha256，放置位置請呼叫ensureBins()自其錯誤之err.missing[]取得)；LDAP回報之錯誤為其原始訊息；Net程式啟動失敗以'spawn['開頭；Net程式以非0結束以'code['開頭；逾時以'timeout['開頭；Net程式結束但未產生輸出檔為'connLDAP exited without output file'；輸出內容不合格式以'invalid output from connLDAP:'開頭
 * @example
 * import w from 'wsemi'
 * import WLdap from 'w-ldap'
 *
 * async function test() {
 *     let inp
 *     let r
 *     let account = '{account}'
 *     let password = '{password}'
 *     let ldappath = 'LDAP://{PATH}'
 *
 *     inp = {
 *         mode: 'logIn',
 *         account,
 *         password,
 *         ldappath,
 *     }
 *     r = await WLdap(inp)
 *     console.log('logIn', r)
 *     w.fsWriteText('logIn.txt', w.o2j(r, true))
 *
 *     inp = {
 *         mode: 'listUsers',
 *         account,
 *         password,
 *         ldappath,
 *     }
 *     r = await WLdap(inp)
 *     w.fsWriteText('listUsers.txt', w.o2j(r, true))
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log('catch', err)
 *     })
 *
 */
async function WLdap(input = {}, opt = {}) {

    //isWindows
    if (!isWindows()) {
        return Promise.reject('operating system is not windows')
    }

    //check, 須為一般物件; 缺鍵者(含空物件)由其後各鍵之檢測以該鍵之固定訊息拒絕
    if (!isPlainObj(input)) {
        return Promise.reject('invalid input')
    }

    //rdInput, 只讀input之自有鍵且每鍵只讀一次, 讀取拋錯者同未給, 以該鍵之固定訊息拒絕; input非設定物件, 故不讀其debug與funLog(nested)
    let rdInput = getOptReader('w-ldap WLdap', input, { nested: true })

    //check
    let mode = rdInput.read('mode')
    if (mode !== 'logIn' && mode !== 'listUsers') {
        return Promise.reject(`input.mode needs to be 'logIn' or 'listUsers'`)
    }
    let account = rdInput.read('account')
    if (!isestr(account)) {
        return Promise.reject('invalid input.account')
    }
    let password = rdInput.read('password')
    if (!isestr(password)) {
        return Promise.reject('invalid input.password')
    }
    let ldappath = rdInput.read('ldappath')
    if (!isestr(ldappath)) {
        return Promise.reject('invalid input.ldappath')
    }

    //rd, opt非一般物件、鍵讀取拋錯或非預期者視為未給而取預設(輸入參數之檢測機制K3、V4、V11), opt.debug為true時輸出不含值之警告
    let rd = getOptReader('w-ldap WLdap', opt, { keys: keysOpt, known: keysOpt })

    //ver
    let ver = rd('ver', '4.8', isestr, 'a non-empty string', '4.8')

    //check
    if (!arrHas(ver, ['4.5', '4.6', '4.7.2', '4.8'])) {
        return Promise.reject('opt.ver needs to be one of 4.5, 4.6, 4.7.2 or 4.8')
    }

    //timeout, 有效整數(1~2147483647, 可為數字字串)取轉換後之數值(檢測之值即使用之值, 逾時訊息亦用此值), 未給或非預期之輸入(含超出範圍、Infinity、'0x10'、包裝物件)視為未給而不設限(輸入參數之檢測機制K3)
    let timeout = rd.int('timeout', timeoutMax, specTimeout, 'an integer from 1 to 2147483647')

    //fdTmp, 進入時即轉為絕對路徑: os.tmpdir()原樣回傳環境變數TEMP之相對路徑, 其後工作目錄改變時才不影響輸出檔之讀取與刪除
    let fdTmp = path.win32.resolve(os.tmpdir())

    //fnExe
    let fnExe = `connLDAP.net${ver}.exe`

    //bundle, exe須與Newtonsoft.Json.dll相鄰, 故經ensureBins取得檔案組(校驗後整組放在同一資料夾), 失敗以字串拒絕
    let bundle = null
    try {
        let bins = await ensureBins()
        bundle = bins.bundles.connLDAP
    }
    catch (err) {

        //訊息不帶路徑與sha256(規格V20): E_OFFLINE_MISSING時wsemi之訊息指向錯誤物件之missing欄位, 但字串無此欄位, 故改為只含組名與固定說明(放置位置請呼叫ensureBins()自其err.missing[]之cachePath、mirrorPath、bundle.files[]取得); 其他錯誤碼沿用wsemi之訊息(其已不帶值與路徑)
        if (get(err, 'code') === 'E_OFFLINE_MISSING') {
            let names = (Array.isArray(get(err, 'missing')) ? err.missing : []).map((v) => get(v, 'name')).filter((v) => isestr(v))
            if (names.length === 0) {
                names = ['connLDAP']
            }
            return Promise.reject(`ensureBins[E_OFFLINE_MISSING]: offline: ${names.join(', ')} is not in the cache or the mirror; to get where to place it, call ensureBins() of this package and read the err.missing[] (cachePath, mirrorPath, bundle.files) of its E_OFFLINE_MISSING error`)
        }

        return Promise.reject(`ensureBins[${get(err, 'code', '')}]: ${get(err, 'message', '')}`)
    }

    //prog, fdExe
    let prog = get(bundle, ['files', fnExe], null)
    if (!isestr(prog)) {
        return Promise.reject(`${fnExe} is not in the bundle of connLDAP`)
    }
    let fdExe = bundle.dir
    // console.log('prog', prog)

    //id
    let id = genID()

    //fnOut, fpOut, 輸出檔名由WLdap決定, 輸出檔落在作業系統暫存夾, 不寫入exe所在之快取夾
    let { fnOut, fpOut } = getOutPlace(fdExe, fdTmp, id)

    //cleanOutputs, 清除同一資料夾內前次遺留之輸出檔, 盡力而為
    if (!cleaned) {
        cleaned = true
        await cleanOutputs(path.dirname(fpOut))
    }

    //payload, 只轉交exe所需之欄位另建物件, 不改動呼叫端之input
    let payload = {
        mode,
        account,
        password,
        ldappath,
        '__System:OutputFilename': fnOut,
    }

    //b64Input
    let b64Input = str2b64(JSON.stringify(payload))

    //exec, 輸入經stdin交給exe, 不出現在程序之命令列
    let exec = null
    try {
        exec = await execCli(prog, [], { input: b64Input, timeoutMs: timeout })
    }
    catch (err) {
        //execCli於spawn同步失敗(如EPERM、UNKNOWN)時會拋錯, 轉為同格式之結果物件, 只取code與message
        exec = {
            ok: false,
            code: null,
            error: `${get(err, 'code') || 'UNKNOWN'}: ${get(err, 'message', '')}`,
            stdout: '',
            stderr: '',
        }
    }

    //file, exe未正常結束者只依exec判定, 不讀輸出檔
    let file = exec.ok ? await readOutput(fpOut) : null

    //unlinkSync, 清理盡力而為, 不決定結局
    try {
        fs.unlinkSync(fpOut)
    }
    catch (err) {}

    //judgeResult
    let r = judgeResult({ exec, timeoutMs: timeout, file })
    if (r.state === 'error') {
        return Promise.reject(r.msg)
    }
    return r.msg
}


//ensureBins, 預先取得並校驗外部執行檔組connLDAP(離線部署前於連網機器呼叫, 見README), 以靜態屬性匯出以維持單一default匯出
WLdap.ensureBins = ensureBins


export default WLdap

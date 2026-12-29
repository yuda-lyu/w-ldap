import fs from 'fs'
import path from 'path'
import { isOutName } from './getOutPlace.mjs'


//ageMax, 輸出檔最後修改逾此毫秒數(24小時)者才視為遺留: exe至多執行數分鐘, 他行程執行中之輸出檔不會這麼舊
let ageMax = 24 * 60 * 60 * 1000


/**
 * 清除資料夾內遺留之輸出檔(行程於exe寫出後、讀取刪除前結束，或當時刪不掉者)
 *
 * 只刪檔名合於本套件輸出檔之完整格式、為一般檔案(不含連結與資料夾)、且最後修改逾24小時者；清除為盡力而為，讀不到或刪不掉者略過，不拋錯
 *
 * @ignore
 * @param {String} fd 輸入輸出檔所在資料夾絕對路徑字串
 * @returns {Promise} 回傳Promise，清除結束時resolve，不reject
 */
async function cleanOutputs(fd) {
    let fns = []
    try {
        fns = await fs.promises.readdir(fd)
    }
    catch (err) {}
    for (let fn of fns.filter(isOutName)) {
        let fp = path.join(fd, fn)
        try {
            let st = await fs.promises.lstat(fp)
            if (st.isFile() && Date.now() - st.mtimeMs > ageMax) {
                await fs.promises.unlink(fp)
            }
        }
        catch (err) {}
    }
}


export default cleanOutputs

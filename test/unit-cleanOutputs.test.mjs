import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import h from './tools/wldapHarness.mjs'


//斷言之依據: cleanOutputs 之 JSDoc 與 README〈Output file〉(只刪最後修改[逾]24 小時者; 盡力而為, 不拋錯)
//經 WLdap 之行為(檔名、種類、只於第一次呼叫)見 unit-WLdapOutput.test.mjs; 本檔只在 test/_tmp/unit-cleanOutputs/ 內建檔與刪檔


describe('unit-cleanOutputs', function() {

    let fdRoot = h.fdTmp('unit-cleanOutputs')
    let day = 24 * 3600 * 1000
    let now = Date.now
    let cleanOutputs = null

    before(async function() {
        h.rmrf(fdRoot)
        fs.mkdirSync(fdRoot, { recursive: true })
        cleanOutputs = (await import('../src/cleanOutputs.mjs')).default
    })

    afterEach(function() {
        Date.now = now
    })

    after(function() {
        h.rmrf(fdRoot)
    })

    it('恰滿 24 小時者保留, 多 1 毫秒者刪除', async function() {
        let fp = path.join(fdRoot, `_wldap_${'a'.repeat(32)}`)
        fs.writeFileSync(fp, 'x', 'utf8')
        let t = Date.UTC(2026, 0, 2, 3, 4, 5)
        fs.utimesSync(fp, new Date(t), new Date(t))
        assert.equal(fs.lstatSync(fp).mtimeMs, t)
        Date.now = () => t + day
        await cleanOutputs(fdRoot)
        assert.equal(fs.existsSync(fp), true)
        Date.now = () => t + day + 1
        await cleanOutputs(fdRoot)
        assert.equal(fs.existsSync(fp), false)
    })

    it('資料夾不存在 → 不拋錯', async function() {
        assert.equal(await cleanOutputs(path.join(fdRoot, 'none')), undefined)
    })

})

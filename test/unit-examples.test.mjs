import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import cp from 'child_process'
import { pathToFileURL } from 'url'
import h from './tools/wldapHarness.mjs'


//公開範例之執行測試: README、JSDoc 與 g.mjs 之範例取原文, 只把本套件之匯入路徑改為沙箱之 src/WLdap.mjs, 於空資料夾以子行程執行; 執行檔為替身, 不連 LDAP
//範例自帶 catch 只印訊息, 故除離開碼外另斷言沒有印出 catch


//success, 替身所寫之內容(以原文書寫, 不經數字); want, 使用端應得之值
let success = '{"success":[{"Path":"LDAP://stub/CN=u","Properties":{"samaccountname":["u"],"pwdlastset":[133800000000000001]}}]}'
let want = [{ Path: 'LDAP://stub/CN=u', Properties: { samaccountname: ['u'], pwdlastset: ['133800000000000001'] } }]


//readText, 讀檔並統一換行
let readText = (fn) => fs.readFileSync(path.join(h.fdRepo, fn), 'utf8').replace(/\r\n/g, '\n')


//blockAfter, 取 README 某標題後第一個程式碼區塊
let blockAfter = (md, title) => {
    let i = md.indexOf(`\n${title}\n`)
    assert.ok(i >= 0, `README 應有標題: ${title}`)
    let m = md.slice(i).match(/\n```alias\n([\s\S]*?)\n```\n/)
    assert.ok(m, `${title} 之後應有程式碼區塊`)
    return m[1]
}


describe('unit-examples', function() {

    let fdRoot = h.fdTmp('unit-examples')
    let fpStub = path.join(fdRoot, 'StubConnLdap.exe')

    //runExample, 於空資料夾執行範例, 回傳輸出與所寫之檔
    let runExample = (name, code) => {
        let fd = h.makeSandbox(fdRoot, name, { exe: 'stub', fpStub, behavior: { file: 'json', content: success } })
        let fdWork = path.join(fd, 'work')
        fs.mkdirSync(fdWork)
        let url = pathToFileURL(path.join(fd, 'src', 'WLdap.mjs')).href
        let s = code.replace(/^import WLdap from '(w-ldap|\.\/src\/WLdap\.mjs)'$/m, `import WLdap from '${url}'`)
        assert.notEqual(s, code, `${name}: 範例應匯入本套件`)
        let fp = path.join(fd, 'example.mjs')
        fs.writeFileSync(fp, s, 'utf8')
        let r = cp.spawnSync(process.execPath, [fp], { cwd: fdWork, env: h.envOf(fd), encoding: 'utf8', timeout: 60000, windowsHide: true })
        assert.equal(r.status, 0, r.stderr)
        assert.equal(r.stderr, '')
        assert.ok(!r.stdout.includes('catch'), r.stdout)
        let files = Object.fromEntries(h.listFiles(fdWork).map((fn) => [fn, JSON.parse(fs.readFileSync(path.join(fdWork, fn), 'utf8'))]))
        return { stdout: r.stdout, files }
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

    it('README〈Example〉可直接執行, 並寫出 logIn.txt 與 listUsers.txt', function() {
        let r = runExample('readme-example', blockAfter(readText('README.md'), '#### Example:'))
        assert.ok(r.stdout.startsWith('logIn '), r.stdout)
        assert.deepEqual(r.files, { 'logIn.txt': want, 'listUsers.txt': want })
    })

    it('README〈用法〉可直接執行', function() {
        let r = runExample('readme-usage', blockAfter(readText('README.md'), '## 用法'))
        assert.ok(r.stdout.startsWith('logIn '), r.stdout)
        assert.ok(r.stdout.endsWith('listUsers 1\n'), r.stdout)
        assert.deepEqual(r.files, {})
    })

    it('WLdap 之 JSDoc 範例可直接執行', function() {
        let m = readText('src/WLdap.mjs').match(/\n \* @example\n([\s\S]*?)\n \*\/\nasync function WLdap\(/)
        assert.ok(m, 'JSDoc 應有 @example')
        let r = runExample('jsdoc', m[1].split('\n').map((s) => s.replace(/^ \* ?/, '')).join('\n'))
        assert.deepEqual(r.files, { 'logIn.txt': want, 'listUsers.txt': want })
    })

    it('g.mjs 可直接執行', function() {
        let r = runExample('g', readText('g.mjs'))
        assert.deepEqual(r.files, { 'logIn.txt': want, 'listUsers.txt': want })
    })

    it('README〈Integers in the result〉之換算: 字串與數字皆可用', function() {
        let code = blockAfter(readText('README.md'), '### Integers in the result')
        let calc = (v) => new Function('user', `${code}\nreturn date.toISOString()`)({ Properties: { pwdlastset: [v] } }) // eslint-disable-line no-new-func
        //133800000000000001 個 100 奈秒 = 13380000000 秒餘, 減 1601 至 1970 之 11644473600 秒 = 1735526400 秒
        assert.equal(calc('133800000000000001'), new Date(1735526400 * 1000).toISOString())
        assert.equal(calc('133800000000000001'), '2024-12-30T02:40:00.000Z')
        assert.equal(calc(0), '1601-01-01T00:00:00.000Z')
    })

})

# w-ldap
A LDAP tool for windows.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-ldap.svg?style=flat)](https://npmjs.org/package/w-ldap) 
[![license](https://img.shields.io/npm/l/w-ldap.svg?style=flat)](https://npmjs.org/package/w-ldap) 
[![npm download](https://img.shields.io/npm/dt/w-ldap.svg)](https://npmjs.org/package/w-ldap) 
[![npm download](https://img.shields.io/npm/dm/w-ldap.svg)](https://npmjs.org/package/w-ldap) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-ldap.svg)](https://www.jsdelivr.com/package/npm/w-ldap)

## 定位
於Windows進行AD(LDAP)登入驗證與取得使用者清單

## 何時用 / 不適用
- 適用:Windows 上之 Node.js 服務以帳號密碼向 AD(LDAP)驗證登入(`mode: 'logIn'`)
- 適用:取得 AD 中帶 `sAMAccountName` 屬性之項目清單供帳號或權限同步(`mode: 'listUsers'`;未限定物件類別,須自行篩選)
- 適用:無法連外之主機以鏡像預先放置執行檔後使用(見〈External executables〉)
- 不適用:非 Windows 環境(以 .NET Framework 執行檔連接 LDAP)
- 不適用:自訂查詢條件、群組查詢或寫入目錄(只提供 `logIn` 與 `listUsers`,查詢以 `sAMAccountName` 屬性進行)
- 不適用:瀏覽器端之權杖登入狀態檢查與登出流程,請用 `w-ui-loginout`(該套件亦不含帳密輸入畫面)

## API 一覽
<!-- wpt:api:start files=WLdap.mjs,ensureBins.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WLdap | input, input.mode, input.account, input.password, input.ldappath, [opt], [opt.ver], [opt.timeout], [opt.debug], [opt.funLog] | 呼叫LDAP服務進行登入或取得使用者清單，係呼叫Net程式呼叫LDAP取得資料，故會有Net Framework版本與作業系統限制 |
| ensureBins | [opt] | 取得本套件之外部執行檔組connLDAP(connLDAP.net4.5.exe、connLDAP.net4.6.exe、connLDAP.net4.7.2.exe、connLDAP.net4.8.exe與其相鄰之Newtonsoft.Json.dll): 首次使用時下載(或自鏡像取得)並以bin/manifest.json之SHA-256與大小逐檔校驗，整組發布於同一資料夾，之後自快取取得(亦校驗) |

<!-- wpt:api:end -->

## Core
> `w-ldap` is based on the `Microsoft .Net Framework`, and only run in `Windows`.

## Installation

### Using npm(ES6 module):
```alias
npm i w-ldap
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-ldap/blob/master/g.mjs)]
```alias
import w from 'wsemi'
import WLdap from 'w-ldap'

async function test() {
    let inp
    let r
    let account = '{account}'
    let password = '{password}'
    let ldappath = 'LDAP://{PATH}'

    inp = {
        mode: 'logIn',
        account,
        password,
        ldappath,
    }
    r = await WLdap(inp)
    console.log('logIn', r)
    w.fsWriteText('logIn.txt', w.o2j(r, true))

    inp = {
        mode: 'listUsers',
        account,
        password,
        ldappath,
    }
    r = await WLdap(inp)
    w.fsWriteText('listUsers.txt', w.o2j(r, true))

}
test()
    .catch((err) => {
        console.log('catch', err)
    })

// => logIn {
//     //LDAP user information
// }
// see logIn.txt and listUsers.txt for details
```

### Input and options

- `input` and `opt` must be plain objects. Only their own properties are read, each one once. Anything else as `input` (an array, a class instance, `null`, ...) rejects with `invalid input`; anything else as `opt` counts as not given.
- `mode`, `account`, `password` and `ldappath` are required, and they are checked in this order. A missing, empty or unreadable one (all four are missing in `{}`) rejects with a fixed string and nothing is started: `input.mode needs to be 'logIn' or 'listUsers'`, `invalid input.account`, `invalid input.password`, `invalid input.ldappath`. There is no default server: `ldappath` is never replaced by another address.
- Every rejection is a string. The strings written by this package contain neither the account nor the password.
- `opt.debug` (default `false`) and `opt.funLog` (default `console.warn`): with `debug: true`, an unknown key of `opt` or a value that is not used is reported once per process. The warning never contains the value. It names an unknown key only when the key is a short identifier (at most 32 letters, digits, `_` or `$`, not starting with a digit); all other unknown keys, such as `'time-out'`, share one warning without a name.

### Integers in the result

An LDAP entry has the form `{ Path, Properties }`, and each property is an array. Active Directory stores some properties as 64-bit integers, which a JavaScript number cannot always hold. An integer outside `-9007199254740991` to `9007199254740991` (`Number.MAX_SAFE_INTEGER`) is therefore returned as a **string** with exactly the digits of the directory; an integer inside this range is a **number**. The type depends on the value, not on the name of the property:

| Property | Content | Type in the result |
|---|---|---|
| `accountexpires` | time | string for a date and for `'9223372036854775807'` (never expires); number for `0` (never expires) |
| `pwdlastset` | time | string for a date; number for `0` (must change at next logon) |
| `lastlogon`, `lastlogontimestamp`, `lastlogoff`, `badpasswordtime`, `lockouttime` | time | string for a date; number for `0` |
| `usnchanged`, `usncreated` | counter | number up to `9007199254740991`, string above |
| `maxpwdage`, `minpwdage`, `lockoutduration`, `lockoutobservationwindow` | time span (negative) | number; string for `'-9223372036854775808'` (no limit) |
| any other integer, such as `useraccountcontrol` | | the same rule |

A time is the number of 100-nanosecond intervals since 1601-01-01 (UTC). `BigInt(...)` accepts both types:

```alias
let ticks = BigInt(user.Properties.pwdlastset[0]) //string or number
let date = new Date(Number(ticks / 10000n - 11644473600000n))
```

### External executables

The package reaches LDAP through one small .NET program, `connLDAP.net4.x.exe`, which needs its neighbour `Newtonsoft.Json.dll` in the same folder (VB.NET source in `srcVB/`). **They are not part of the npm package**: the package contains only the manifest `bin/manifest.json`, which records the source, SHA-256 and size of every file. The five files form one bundle, `connLDAP`:

| File | Purpose |
|---|---|
| `connLDAP.net4.5.exe`, `connLDAP.net4.6.exe`, `connLDAP.net4.7.2.exe`, `connLDAP.net4.8.exe` | the bridge to LDAP, one per .NET Framework version (`opt.ver`, default `4.8`) |
| `Newtonsoft.Json.dll` | JSON library loaded by the executables; it must sit next to the executable |

Source: `bin/connLDAP/` of the GitHub repository `yuda-lyu/w-ldap`, pinned to the commit recorded in `bin/manifest.json`.

- **First use**: the first call of `WLdap(...)` downloads the five files from `https://raw.githubusercontent.com/yuda-lyu/w-ldap/<commit>/bin/connLDAP/<file>`, checks each one against the SHA-256 and size in `bin/manifest.json`, and publishes them together as one folder `<package root>/bin-cache/<bundle id>/`. Nothing is downloaded when the package is installed. Later calls take the bundle from the cache and check every file again before use (once per process, again if a file changes). A file that does not match the manifest is never used and never left behind; if one file of a cached bundle is tampered with or missing, the whole bundle is fetched again.
- **`WLdap.ensureBins()`** does the same ahead of time (for example on a build machine) and resolves to `{ connLDAP: '<absolute path of the bundle folder>' }`; the file paths are in `bundles.connLDAP.files['connLDAP.net4.8.exe']` (a non enumerable property). It reads the environment variables below.
- **Environment variables** (read by `ensureBins()` and by every call of `WLdap`):
  - `W_BIN_CACHE=<folder>`: keep the cache in `<folder>/w-ldap/<bundle id>/` instead of the package folder (use it when `node_modules` is read-only; several packages can share one folder).
  - `W_BIN_MIRROR=<folder or http(s) base URL>`: look in the mirror before GitHub. The layout is `<mirror>/w-ldap/<bundle id>/<file>` (or `<mirror>/w-ldap/<sha256>/<file>` per file). A file from the mirror is checked against the manifest like any other, so a mirror cannot supply a different file; a file that does not match is refused and the next source is tried.
  - `W_BIN_OFFLINE=1`: never connect to GitHub; use only the cache and the mirror. When a file is missing the call rejects with `ensureBins[E_OFFLINE_MISSING]: ...`; the message only names the missing bundle (`connLDAP`) and says how to prepare it, it contains **no paths and no SHA-256**. The whole bundle (every file with its SHA-256 and size) and the exact cache and mirror paths where it must be put are in the `err.missing[]` of the error of `ensureBins()` (see *Where to put the files when offline* below).
- **Offline deployment** (a machine that cannot reach GitHub):
  1. On a machine with network access set `W_BIN_CACHE` to an empty folder and run a script that calls `ensureBins()` once:

     ```alias
     // prepare.mjs
     import WLdap from 'w-ldap'
     console.log(await WLdap.ensureBins())
     ```

     (PowerShell: `$env:W_BIN_CACHE='D:\mirror'; node prepare.mjs`.) The folder now holds `w-ldap/<bundle id>/` with the five files.
  2. Copy the whole folder to the offline machine and set `W_BIN_MIRROR=<that folder>` (and `W_BIN_OFFLINE=1` to forbid any network access). The first use copies the verified bundle into the local cache.
- **Where to put the files when offline**: `ensureBins()` rejects with an `Error` whose `code` is `E_OFFLINE_MISSING`; read the places from `err.missing[]`. Each entry has `name` (`connLDAP`), `cachePath` (the bundle folder in the cache), `mirrorPath` (the bundle folder in the mirror when `W_BIN_MIRROR` is set, otherwise `null`) and `bundle.files[]` with, for every file of the bundle, `path`, `sha256`, `size`, `missing`, `cachePath` and `mirrorPath` (the whole bundle must be present). **Read `cachePath` / `mirrorPath` from `err.missing[]`.** `WLdap(...)` itself rejects with a string that has no such fields, so after `ensureBins[E_OFFLINE_MISSING]: ...` call `WLdap.ensureBins()` in the same environment:

  ```alias
  import WLdap from 'w-ldap'

  //W_BIN_OFFLINE=1 and the cache and the mirror do not hold the bundle
  try {
      await WLdap.ensureBins()
  }
  catch (err) {
      if (err.code === 'E_OFFLINE_MISSING') {
          console.log(err.missing)
          // => [ { name: 'connLDAP', cachePath: 'D:\\xxx\\…\\<bundle id>', mirrorPath: null, bundle: { id: '<bundle id>', files: [ { path: 'connLDAP.net4.8.exe', sha256: '…', size: …, missing: true, cachePath: '…', mirrorPath: null }, … ] }, … } ]
      }
  }
  ```
- **Output file**: the executable writes its result to a file next to itself, named from a relative path given by `WLdap`. `WLdap` points it to the operating system's temporary folder (`os.tmpdir()`), reads it and deletes it, so nothing is written into the bundle folder (which may be shared or read-only). If the temporary folder and the bundle folder are on different drives or different network shares (also two shares of the same server), no relative path leads from one to the other and the file is written into the bundle folder instead (which then must be writable).
  - The file name is `_wldap_` followed by 32 letters and digits.
  - If another program (a virus scanner, a backup, ...) holds the finished file, `WLdap` reads it again for up to about 2 seconds before it rejects.
  - A file can be left behind when the process ends in the middle of a call. The first call of each process removes such files from the folder it uses: only regular files whose whole name has the form above and that were last modified more than 24 hours ago. Nothing else is touched, and a file that cannot be removed is skipped.

### Breaking changes: external executables

- `connLDAP.net4.x.exe` and `Newtonsoft.Json.dll` are no longer inside the npm package (and `srcVB/` is no longer packed). The first call needs network access to GitHub or a mirror (see above); machines that cannot do either must be prepared as described under *Offline deployment*.
- The executable is no longer looked up under the working directory (`./src/` or `./node_modules/w-ldap/src/`): the files `src/connLDAP.net4.x.exe` and `src/Newtonsoft.Json.dll` no longer exist, so code that used those paths must call `WLdap.ensureBins()` and read `bundles.connLDAP.files[...]` instead. The process may run from any working directory.
- The output file of each call is written to the operating system's temporary folder, not next to the executable (see *Output file*).
- A failure to obtain the executable rejects with the string `ensureBins[<code>]: <message>` (`<code>` is `E_OFFLINE_MISSING`, `E_HASH_MISMATCH`, `E_SIZE_MISMATCH`, `E_HTTP`, `E_NETWORK`, ...) before anything is started (for `E_OFFLINE_MISSING` the string holds no paths and no SHA-256, see *Where to put the files when offline*). Before, a missing executable rejected with the string `can not find folder for connLDAP`.
- `srcVB/connLDAP/connLDAP.vbproj` now builds into `bin/connLDAP/` (was `srcVB/connLDAP/bin/Debug` and `bin/Release`).

### Option: opt.timeout

`WLdap(input, { timeout })` limits the running time of the .NET program. The time needed to obtain the program on first use (download and check, see *External executables*) and to read its output afterwards is not included, so the first call can take longer than `timeout`; call `WLdap.ensureBins()` beforehand (for example when your service starts) to avoid this wait. `timeout` is a number of milliseconds: an integer from `1` to `2147483647`. A numeric string is accepted and read like a number (surrounding spaces are ignored; `'60000'`, `'6e4'` and `'60000.0'` all mean `60000`). When the time is up the .NET program is killed and the call rejects with the string `timeout[<ms>ms]:...`, where `<ms>` is the number that was used.

When `timeout` is not given, or is anything else (`0`, a negative or fractional number, `Infinity`, a number above `2147483647`, `'0x10'`, `'abc'`, a wrapper object, ...), there is no limit: the timer maximum `2147483647` ms (about 24.8 days) is used. No other default timeout applies. If the LDAP server accepts the connection but never answers, the .NET program ends by itself with an error after about 240 seconds.

### Breaking changes: opt.timeout

- `Infinity`, numbers above `2147483647` (for example `3000000000`), `2 ** 60`, and strings such as `'0x10'`, `'Infinity'`, `'1e400'`, `'0b11'` or `'3000000000'` used to end the call after 120000 ms (rejecting with `timeout[Infinityms]:...` and so on), although the documentation says that a missing or invalid `timeout` means no limit. They now mean no limit, like every other value that is not an integer from `1` to `2147483647`.
- The number in `timeout[<ms>ms]` is now the converted number that was used: `' 1000 '` and `'1e3'` give `timeout[1000ms]`; before, the given string was copied into the message (`timeout[ 1000 ms]`). The time limit itself of every valid value is unchanged.

### Breaking changes: result integers, input and output file (after 1.0.108)

- **Integers beyond the safe range are strings.** Before: every integer was a number, so `accountexpires` `9223372036854775807` was returned as `9223372036854776000`. Now: an integer outside `-9007199254740991` to `9007199254740991` is a string with the digits of the directory (`'9223372036854775807'`); all other integers, decimals and exponents are unchanged. What to do: convert the properties listed under *Integers in the result* with `BigInt(...)` before calculating or comparing (`+` with a string joins text), and allow a string where the value is stored or checked as a number.
- **`input` and `opt` must be plain objects, and only their own properties are used.** Before: a class instance and inherited properties were accepted. Now: such an `input` rejects with `invalid input`, a missing own property rejects like one that is not given, and such an `opt` counts as not given. What to do: pass a plain object, for example `{ mode, account, password, ldappath }` or `{ ...settings }`.
- **A property that cannot be read no longer rejects with an `Error` object.** Before: an error thrown by a getter of `input` or `opt` was passed on. Now: a property of `input` rejects with its fixed string (such as `invalid input.account`), a property of `opt` counts as not given. What to do: nothing, unless your code expects that `Error`.
- **The output file is named `_wldap_<32 letters and digits>`** (before: `_<32 letters and digits>`), and files left behind are removed as described under *Output file*. Files with the old name are not removed. What to do: nothing, unless a rule of yours (such as a virus scanner exclusion) refers to the old name; old files in the temporary folder can be deleted by hand.

### Breaking changes: output file on network shares, empty input (after 1.0.109)

- **Two shares of the same server count as different places for the output file.** Before: with the bundle folder on one share and the temporary folder on another share of the same server (such as `\\server\a` and `\\server\b`), the output file was meant for the temporary folder. Now: it is written into the bundle folder, as for different drives. What to do: make the bundle folder writable in this case, or put `W_BIN_CACHE` and `TEMP` on the same share or drive.
- **An `input` without any property rejects with the string of its first missing property.** Before: `{}`, or no `input` at all, rejected with `invalid input`. Now: it rejects with `input.mode needs to be 'logIn' or 'listUsers'`, like any other plain object without `mode`; `invalid input` is only used when `input` is not a plain object. What to do: change code that compares the string for this case.
- **A plain object with a `Symbol.toStringTag` is accepted as `input`.** Before: it rejected with `invalid input`. What to do: nothing.

## 用法
前置條件:Windows、.NET Framework(預設 4.8)、可連線之 AD 與有效帳密;首次使用會自 GitHub 下載執行檔(離線部署見〈External executables〉)。把 `{account}` 等佔位字換成實際值。

```alias
import WLdap from 'w-ldap'

let input = {
    account: '{account}',
    password: '{password}',
    ldappath: 'LDAP://{PATH}',
}

try {
    let user = await WLdap({ ...input, mode: 'logIn' }, { timeout: 60000 })
    console.log('logIn', user)

    let users = await WLdap({ ...input, mode: 'listUsers' }, { timeout: 60000 })
    console.log('listUsers', users.length)
}
catch (err) {
    console.log('catch', err)
}
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-ldap/global.html).

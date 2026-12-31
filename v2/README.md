# Secure Vault 2.0 · 開發測試分支

此目錄是新版核心原型，**不可用於真實密碼**。原本 Android/iOS 專案保留；尚未進行 APK 覆蓋安裝或資料遷移。

## 已完成的工程項目
- 共用瀏覽器 JavaScript 核心：AES-256-GCM、隨機 96-bit nonce、以 vault ID 與 revision 綁定 AAD；使用 Argon2id（64 MiB、3 次、1 lane）派生主密碼包裝金鑰。
- 獨立隨機資料金鑰、同步權杖、離線復原金鑰；SQLite 僅持有密文與同步權杖雜湊。單次管理者初始化權杖，無開放註冊。
- revision compare-and-swap，避免兩裝置同時儲存造成靜默覆蓋。
- 三欄桌面及手機 RWD、分類、自訂欄位、搜尋、收藏、複製、閒置/背景鎖定、舊版 v1 JSON 本機合併匯入。
- 開發伺服器固定綁定 loopback，沒有公網反向代理。不要將此 Python 測試伺服器公開。

## 測試（只使用虛構資料）
在 v2 目錄：
```
node --test tests/crypto.test.mjs  # Node 24+，測試以 Node Argon2id adapter 驗證
python3 -m unittest discover -s tests -v
python3 vendor.py  # 下載固定版本 hash-wasm，驗證 npm SHA-512
python3 server.py --db /path/to/disposable-test.sqlite --provision
python3 server.py --db /path/to/disposable-test.sqlite --port 8765
```
本機瀏覽器開啟 `http://localhost:8765`，使用一次性測試初始化權杖與虛構主密碼；不應使用正式資料，也不要將權杖寄送或提交 Git。

## 尚待完成／正式上線阻擋事項
- WebAuthn/PRF 需真實 HTTPS origin 及實際通行金鑰驗證（程式已新增）。
- Native Android Keystore 插件的實機測試、原簽章驗證、保留原檔，APK 建置及覆蓋更新測試。
- 跨 vault 備份復原、加密快取與備份實機驗證。分類編輯排序及密碼產生器已新增。
- API 正式限流及服務層防護、完整輸入/異常測試、持久化備份與安全審查；目前 envelope 使用高熵 UUID 定位，但無額外伺服器身份驗證，正式版必須強化。
- Tailscale HTTPS（確認目標主機沒有 Tailscale；需另行完成 tailnet 入網及核對可用 ACL）；未授權公網暴露。
- 瀏覽器環境與手機完整端到端測試。

威脅界線：伺服器提供網頁程式，若主機或部署鏈遭入侵，攻擊者可能竄改 JavaScript；不能宣稱已完成獨立安全稽核或零知識保證。

## 第二輪開發
- 通行金鑰：使用 python-fido2 2.3.0 驗證註冊及 assertion，限定 exact origin、RP ID、user verification、120 秒單次 challenge；PRF 結果只在前端包裝 bundle，不包含於 API credential JSON。PRF 不支援時回主密碼。裝置可撤銷未來通行金鑰登入，但無法撤回先前已解密的本機資料或已擷取的同步權杖。
- 加密離線快取：只存 envelope、AES-GCM payload、revision 與密文草稿；網路恢復手動同步；CAS 衝突不覆寫，保留草稿，可先下載加密備份再捨棄。Service worker 僅快取靜態 app shell。加密備份目前限同一 vault ID 和同一把資料金鑰還原。
- 原生 Android：新增 Keystore CryptoObject plugin，強生物辨識每次授權 AES-GCM、禁止整機備份、禁止明文 HTTP，生成獨立測試套件 `com.jingsyuan.securevault.v2test`，不覆蓋正式 App；正式 origin 由建置時固定。未完成簽章與實機指紋驗證，勿安裝替換正版。
- Passkey 測試依賴與執行：
  ```
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
  .venv/bin/python -m unittest discover -s tests -v
  node --test tests/crypto.test.mjs tests/cache.test.mjs
  node tests/integration.mjs
  .venv/bin/python server.py --db /path/to/disposable-test.sqlite --port 8765 --origin http://localhost:8765
  ```
  正式環境須明確配置真實私人 HTTPS origin，不能把 localhost 測試 credential 作為正式登入。
- Android 獨立測試建置：在 Git repo 根目錄先產生 `v2/web/argon2.umd.min.js`，再執行 `python3 v2/native/prepare_test.py . /path/to/new-disposable-project`。在新目錄 npm ci、npx cap sync android，再建置 debug APK。此 APK 未設定私人 HTTPS 時不能連線真實伺服器。正式簽章、原始套件資料相容與實際生物辨識尚待確認。

### Browser regression
`tests/browser.test.cjs` uses Playwright/Chromium with synthetic records. Set `CHROME_BIN` if Chromium is not installed in Playwright's default location; set `TEST_PRF=1` to exercise an emulated CTAP2 PRF authenticator. Desktop 1280px and mobile 390px layouts, offline unlock/resync, masked secret and verified PRF unlock passed. A virtual authenticator cannot replace a real phone fingerprint or Windows Hello test.

On POCO, use `bash v2/native/build_test.sh /path/to/new-test-build` with the real Android SDK location exported (optional second argument is the future fixed HTTPS origin). This build removes unused legacy biometric/filesystem/share packages from the **disposable build only**. Production npm dependency audit passed after removal; legacy development tooling still reports advisories and needs a version upgrade before release.

Staging APK on POCO successfully compiled with Android SDK 34, Gradle 8.7 and AGP 8.6.1. API 35 is incompatible with this device's AAPT2; API 33 is too old for Capacitor dependencies. The test package uses a debug signature distinct from the original app.

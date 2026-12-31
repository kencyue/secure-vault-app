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
- 獨立 HTTPS 測試入口已改為 Nginx 驗證保護；正式資料上線仍須審查。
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

## 公網 HTTPS 測試入口（不需要 VPN）
測試站固定 origin 為 `https://vault.kencyue.duckdns.org`，使用獨立 TLS 憑證及 Nginx 全站 Basic authentication、IP 限流、loopback-only Python backend。HTTPS gateway 密碼與 vault 主密碼完全分離；gateway 密碼不得放進 Git 或 APK。原生測試 APK 建置時指定 origin 及 gateway 使用者名稱，例如 `bash v2/native/build_test.sh /path/to/new-test-build https://vault.kencyue.duckdns.org ken`。主密碼解鎖時輸入 gateway 密碼；啟用原生生物辨識後以 Keystore 加密保存。瀏覽器使用 HTTP 登入提示，API vault token 以 X-Vault-Authorization 傳遞以避免衝突。反向代理剝除 Authorization，不得將 gateway 憑證轉送至應用程式。
新 origin 需要重新註冊通行金鑰；舊 origin 的憑證不可跨站解鎖。測試站只允許虛構測試資料；仍須完成正式簽章、實機生物辨識、部署安全審查及備份演練才可遷移真實帳密。

### Android 2.0.1 test fix
- Android native backup selection uses ACTION_OPEN_DOCUMENT; read limit 4 MiB, no persistent URI grants. Both v1 JSON and v2 encrypted backup supported from the same menu; v1 always merges with confirmation. No automatic import.
- System picker and strong-biometric prompts may temporarily obscure the app; vault UI is hidden while a bounded system operation is pending. Ordinary background transitions still lock. Stale results after locking or timeout are discarded.
- Keystore GCM AAD is supplied after successful CryptoObject authentication, retaining the same AAD and key format. Actual enrolled fingerprint confirmation requires a real device/user.

### 2.1 登入與安全性
- Desktop workspace uses a dark navigation rail, searchable list and detail panel. Mobile has a compact header, list, and dedicated settings/detail views.
- Settings allows changing the single HTTP Basic username/password (current gateway credentials plus vault authorization) and the master password (current password verified on client, new Argon2id salt and AES-GCM key wrapping). No automatic rotation, no additional accounts.
- Master password changes preserve the existing data key, sync token and recovery key. Old offline copies cannot be remotely revoked. Successful online sync refreshes the envelope. Gateway changes invalidate old gateway credentials and require new login; Android may need fingerprint re-enrollment.
- Deployment: opt in to `--gateway-file /var/lib/secure-vault-gateway/htpasswd` with a directory owned by the service user and group readable by Nginx (setgid group www-data; directory 2750, file 0640). Nginx uses the same htpasswd path; old file kept as a root-only rollback backup. No gateway passwords in Git.

### 2.1.1 Flexible item formats
New items start as a single custom field. The format selector offers login, single password/PIN, Wi-Fi, secure notes, API key and card/member information; every label and visibility option remains editable. Templates are UI conveniences, not a new storage schema. Existing records retain their fields and ordering. Switching a populated unsaved template asks for confirmation. Hidden multiline values stay masked until explicitly revealed.

### 2.1.2 Appearance and branding
The launcher and in-app brand use Secure Vault, with no test/development suffix in the display name. The isolated test package ID and signing key remain unchanged; this is not a formal security release. Light, dark and follow-system themes are selectable on the login and Settings screens, saved locally per device, and respond to system theme changes. Authentication, encrypted record format and backend configuration are unchanged.

### 2.1.3 Item ordering
Drag the dedicated handle on a category's complete item list (desktop and touch), or use up/down keys while focused on the handle. All-item view displays groups separately and permits reordering within each group. Search and favorites disable drag to avoid moving hidden records. SortableJS 1.15.6 is vendored locally with its MIT license; npm tarball SHA-512 verified (see source distribution). Reordering changes only the encrypted items array, uses ordinary revision/CAS synchronization, preserves every record, and works offline via the encrypted draft.

### 2.1.4 Trusted browsers and field ordering
- Web users may opt in to remembering their private browser for 30 days after unlocking the vault, or in Settings → 信任此瀏覽器. The randomly generated gateway token is stored in an origin-bound Secure/HttpOnly/SameSite=Strict cookie; Oracle stores its hash and expiration in a separate `trusted-devices.sqlite` file. At most 20 tokens are active. Changing gateway credentials invalidates every remembered browser. Settings can revoke the current/all browser tokens. The cookie does not unlock the vault or contain any master password, recovery key, or encryption key. Passkey PRF or the master password is still required after locking; no change to the 5-minute/background lock. Do not enable on shared computers.
- Nginx requires either the existing HTTP Basic credentials or a valid internal auth_request result. The internal endpoint is not publicly accessible. Keep the backend bound to loopback; forward Cookie in the internal subrequest, never the Basic Authorization header. Preserve TLS/limits. Never cache authenticated API responses.
- In both web and Android, item detail and edit views support reordering fields using a dedicated drag handle (or arrow keys). Detail-view changes sync immediately; edit-view changes are committed when saved. Only the encrypted array order changes, all labels, values, visibility flags, and IDs are preserved.

### 2.1.5 Web trusted-browser status
The login checkbox now reflects the server-validated current browser cookie and its remaining lifetime, not a new unchecked form on every render. Checking or unchecking changes trust only after a successful online vault unlock; leaving the verified checkbox unchanged does not renew the original 30-day expiry. No credentials or vault data are returned by the read-only cookie-status endpoint.

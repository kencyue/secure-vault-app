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
- WebAuthn 註冊/登入挑戰、PRF 解鎖與裝置撤銷；需要真實 HTTPS origin 及實機驗證。
- Native Android Keystore + 生物辨識解鎖，原簽章驗證、保留原檔，APK 建置及覆蓋更新測試。
- 加密離線快取、加密備份與安全復原 UI（本版僅實作金鑰復原核心）、可靠衝突處理介面、分類編輯排序、密碼產生器。
- API 限流、完整輸入/異常測試、持久化備份與安全審查；目前 envelope 使用高熵 UUID 定位，但無額外伺服器身份驗證，正式版必須強化。
- Tailscale HTTPS（確認目標主機沒有 Tailscale；需另行完成 tailnet 入網及核對可用 ACL）；未授權公網暴露。
- 瀏覽器環境與手機完整端到端測試。

威脅界線：伺服器提供網頁程式，若主機或部署鏈遭入侵，攻擊者可能竄改 JavaScript；不能宣稱已完成獨立安全稽核或零知識保證。

# 密碼快捷面板 — 本機儲存 + 生物辨識鎖定版

把原本的 Tampermonkey 腳本改成獨立的 Android / iOS App：資料只存在裝置本機，開啟 App 需要生物辨識（指紋/臉部）解鎖，辨識失敗或裝置沒有生物辨識時會自動改用系統的裝置密碼/PIN。App 切到背景再切回來也會重新要求解鎖。

## 資料夾說明

```
secure-vault-app/
├── www/
│   └── index.html        ← App 本體
├── package.json
├── capacitor.config.json
└── README.md
```

## 建置步驟（跟記帳 App 完全一樣）

```bash
npm install
npx cap add android      # 或 npx cap add ios（需要 Mac + Xcode）
npx cap sync
npx cap open android     # 打開 Android Studio，點 Run 安裝到手機
```

## 第一次搬資料

App 裝好、第一次解鎖後：

1. 進「設定 → 匯入備份檔」
2. 選擇這個資料夾裡的 `migration-seed.json`
3. 選「確定＝合併」即可，你原本 Tampermonkey 裡的五個分類（個人資料、銀行帳戶、信用卡帳戶、Google、Proton）跟裡面的項目都會直接出現。

匯入完成後，建議把 `migration-seed.json` 從手機的下載資料夾刪掉（它是明文檔案，用途只是搬一次資料）。

## ⚠️ 安全性重要提醒

這個 App 的資料保護分兩層：

1. **App 鎖**：生物辨識/裝置密碼，沒解鎖看不到任何畫面內容。
2. **儲存位置**：資料存在 Android 幫每個 App 隔離出來的私有空間（`Directory.Data`），一般情況下其他 App 或使用者無法直接讀取，但這**不是加密**，如果手機被 root 或用 ADB 完整備份，理論上還是有機會把檔案挖出來看到明文內容。

如果想要更高等級的保護（例如檔案本身也加密、用 Android Keystore 保護金鑰），這個是可以再加強的，之後想做隨時可以告訴我。日常使用上，建議至少做這兩件事：

- 在 `android/app/src/main/AndroidManifest.xml` 的 `<application>` 標籤加上 `android:allowBackup="false"`，避免 ADB/雲端整機備份把資料檔一起備份出去。
- 不要把 `migration-seed.json`、或未來匯出的備份檔隨意留在雲端硬碟、Email 附件裡；備份完就下載到本機或直接刪除。

## 日常操作

- **新增分類 / 項目**：主畫面右上「＋」或項目列表下方的「新增項目」按鈕，之後改密碼、加帳號都直接在 App 裡做，不需要碰程式碼、不需要重新 build。
- **標記隱藏欄位**：新增/編輯項目時，每個欄位右邊有個眼睛圖示，點一下切換「預設遮住」或「預設顯示」。遮住的欄位在主畫面上也有一個臨時的眼睛圖示，可以點一下先看一眼，不會改變原本設定。
- **搜尋**：右上角放大鏡，可以用標題或欄位標籤搜尋。
- **備份**：設定裡「資料備份」，隨時可以匯出/匯入 JSON 備份檔，換手機時用這個搬資料。

# QWER 手燈調色器（iOS Web Bluetooth + 模擬除錯版）

🌐 **線上網址（iPhone 請用 Bluefy 開啟）：** https://chenrex99-bit.github.io/qwer-lightstick/

零建置、純前端（HTML / CSS / JS）的 QWER 官方手燈控制與 BLE 協定探測工具，核心解決**「原廠沒有黃色選項／沒有官方 App」**的問題。

- **現在就能玩**：免安裝 Node / Python，雙擊 `index.html` 即可在瀏覽器中使用**模擬手燈模式**預覽擴音器手燈效果、自由調色、燈效與逆向練習。
- **拿到實體手燈即用**：部署到 HTTPS 後，在 iPhone 上用免費 App **Bluefy - Web BLE Browser** 打開即可直連真實手燈藍牙。

## 目錄結構

```text
qwer-lightstick/
├── index.html          # 主介面（3 Tab：調色 / 協定探測 / 使用指南）
├── styles.css          # iOS 深色玻璃擬態風格與光暈動畫
├── manifest.json       # PWA 設定（相對路徑 + PNG 圖示）
├── sw.js               # 離線快取 Service Worker（快取優先 + 背景更新）
├── icons/              # PWA 圖示（192x192 / 512x512）
├── start-local.ps1     # Windows 零依賴本地靜態伺服器（用於 localhost 測藍牙）
├── js/
│   ├── protocols.js    # BLE 常見燈控/應援棒協定庫、校驗演算法、自訂範本編譯器
│   ├── color-wheel.js  # 高畫質 Canvas HSV 觸控調色盤與色彩換算工具
│   ├── ble-adapter.js  # 統一藍牙適配層（Mock 模擬器 + 真實 Web Bluetooth 串行防阻塞佇列）
│   └── app.js          # 狀態持久化、UI 控制、黃燈協定探測器、日誌與自測
└── README.md
```

## 1. Windows 本地預覽與除錯

### 方式 A：快速預覽模擬模式
直接雙擊打開 `index.html` 即可預覽完整介面與模擬手燈。

### 方式 B：開啟 `http://localhost:8080/` 除錯真實藍牙
在目前目錄打開 PowerShell 執行：

```powershell
powershell -ExecutionPolicy Bypass -File .\start-local.ps1
```

然後用 Chrome 或 Edge 打開 `http://localhost:8080/`（`localhost` 屬於安全環境，可直接呼叫 Web Bluetooth）。

## 2. 在 iPhone 上連線真實 QWER 手燈

iOS 內建 Safari 不支援 Web Bluetooth，需要透過免費瀏覽器 **Bluefy** 開啟：

1. 在 iPhone App Store 安裝 **Bluefy - Web BLE Browser**。
2. 用 **Bluefy** 打開本專案線上網址：https://chenrex99-bit.github.io/qwer-lightstick/ ，並允許藍牙權限。
3. 點擊右上角切到 **真實BLE** 模式。

## 3. 拿到實體 QWER 手燈後的 5 步調通流程

1. 裝入 **3 顆全新 AAA 鹼性電池**，長按手燈按鍵進入藍牙配對模式（通常會藍燈快閃）。
2. 用免費 App **nRF Connect** 掃描並連線手燈，記下帶 `Write` 屬性特徵所在的 **Service UUID**（例如 `6e400001-...` 或 `FFE0`）。
3. 打開本頁面 **協定探測** Tab，將 Service UUID 填入 **自訂 Service UUID**，點擊右上角 **連線** 並鎖定可寫特徵。
4. 點擊 **順序探測下一協定**，逐個發送純黃（`#FFFF00`）測試封包，每次點擊觀察手燈是否變黃。
5. 一旦亮起黃燈，點擊 **手燈亮黃燈了！鎖定此協定**，以後就能在 **調色** Tab 自由調色了！

> **提前演練**：在沒有實體手燈時，你可以在「協定探測」Tab 開啟 **模擬逆向練習模式**，再點「連線」→「順序探測下一協定」，體驗完整的找協定流程。

## 4. 如果 8 種常見協定都未觸發亮燈

- 在「協定探測」將 **GATT 寫入方式** 切換為 `強制 WriteWithResponse` 再重試。
- 點擊 **複製日誌**，把列舉出的 GATT Service/Characteristic UUID 和 TX/RX 日誌貼出來，我可以幫你分析握手指令與協定封包，直接寫入自訂範本。

## 5. 內建自測

在瀏覽器開發者工具 Console 中執行：

```js
window.QWER.selfTest()
```

會驗證 UUID 正規化、Hex 解析、校驗位計算、範本編譯、全部內建協定的黃燈編碼及 HSV/RGB 色彩換算。

## 6. 實體手燈 BLE 偵測紀錄（`BLS-QWER-V1`）

以下為透過 iPhone `nRF Connect` 與 `Bluefy` 實測取得的硬體與 GATT 資訊（已省略個人裝置序號）：

### 基本裝置資訊（`180A`）
- **廣播名稱 / 型號（`2A24`）**：`BLS-QWER-V1`
- **製造商（`2A29`）**：`BEATRO`（韓國 `BEATRO Co., Ltd.`，`www.beatro.co.kr`）
- **序號（`2A25`）**：`BL-...`（已去識別化）

### GATT 服務列表
| Service UUID | 說明 |
| :--- | :--- |
| `1800` / `1801` | 標準 Generic Access / Generic Attribute |
| `180A` | Device Information（唯讀裝置資訊） |
| `180F` | Battery Service（`2A19` 每 5 秒回報電量 Notify，實測在 `0x1C`–`0x44` 跳動） |
| `FE59` | **Nordic DFU 韌體更新服務**（含 `8EC90003-...` `Write, Indicate`）— **請勿寫入測試封包** |
| **`8EC91001-F315-4F60-9FB8-838830DAEA50`** | **BEATRO 自訂控制服務**（已加入預設掃描清單） |

### 控制服務特徵值（`8EC91001-...`）
| Characteristic UUID | 屬性 | 讀取長度 / 觀察結果 |
| :--- | :--- | :--- |
| `8EC91002-F315-4F60-9FB8-838830DAEA50` | `Read, Write` | 20 bytes（例：`5E E8 1C 73 1B EF DE 18 89 A5 6C 6D 22 28 5C 18 44 DC AC AB`） |
| `8EC91003-F315-4F60-9FB8-838830DAEA50` | `Read, Write, Notify` | `N/A`（空值，需先寫入特定指令才可能回應） |
| `8EC91004-F315-4F60-9FB8-838830DAEA50` | `Read, Write` | 20 bytes（例：`4E CA CE EE FE E2 20 F8 A6 6A 61 FF EB D6 52 E0 2B CB C0 26`） |
| `8EC91005-F315-4F60-9FB8-838830DAEA50` | `Read, Notify` | 2 bytes（例：`F7 87`） |
| `8EC91006-F315-4F60-9FB8-838830DAEA50` | `Read, Write, Notify` | 20 bytes（隨時間有少數 bit 變動，超過一半 byte 保持一致，不像是 AES 強加密，推測為固定格式／輕量遮罩封包） |

#### `8EC91006` 兩次讀取差異範例
```text
第 1 次：61 33 57 D3 DA 3B B0 32 CA BE 38 62 67 7C CA B8 1A 0A 6E C1
第 2 次：61 33 77 D7 DA 33 92 30 CB BE 38 62 67 7C CA B8 1A 0A 6C C1
```

### 實測狀態（已成功點亮黃燈！）
- **連線與寫入**：iOS `Bluefy` 已成功連線 `BLS-QWER-V1`，在 `強制 WriteWithResponse` 模式下寫入 `8EC91002-F315-4F60-9FB8-838830DAEA50`（`FE59` 已排除自動選取與通知訂閱）。
- **已驗證可用協定（`beatro_8b`，預設啟用）**：
  ```text
  01 00 00 RR GG BB 00 00
  ```
  - 純黃 `#FFFF00` 實測封包：`01 00 00 FF FF 00 00 00`
  - 協定參考來源：[Midknight88/The-Front-Row-Experience](https://github.com/Midknight88/The-Front-Row-Experience)（同廠牌 BEATRO `8EC91001` / `8EC91002`）
- **註記**：`8EC91002` 在 `Read` 時回傳的 20 bytes 資料並非控制封包格式；實際寫入 8 bytes 明文 `01 00 00 RR GG BB 00 00` 即可直接控制顏色。

## 7. 無網路／演唱會離線使用說明

本專案所有控制與調色邏輯都在瀏覽器本地執行，藍牙連線本身**完全不需要網路**。

### Android（Chrome / Edge）與電腦
1. 在有網路時打開 https://chenrex99-bit.github.io/qwer-lightstick/ 一次。
2. 等待右上角狀態標籤顯示 **`離線就緒`**（`sw.js` 已快取全部檔案）。
3. 之後即使沒有網路（或開飛航模式＋開啟藍牙），也能直接開啟原網址控制手燈。
4. 可點「使用指南」中的 **安裝離線 App 到主畫面** 按鈕，或透過瀏覽器選單「加到主畫面／安裝應用程式」。

### iPhone（Bluefy）
由於 iOS 系統對 WebKit `WKWebView` 的限制，Bluefy 無法在完全關閉 App 後離線重新載入外部網址：
1. 在**有網路時先用 Bluefy 打開本頁**，並切到 **「真實BLE」** 模式。
2. **進場後不要滑掉關閉 Bluefy、也不要下拉重新整理**（頁面已啟用 `overscroll-behavior-y: contain` 避免誤觸重整）。
3. 頁面載入完成後，即使現場無訊號或開飛航模式（保持藍牙開啟），依然能全程連線調色；連線時亦會自動嘗試保持螢幕恆亮。




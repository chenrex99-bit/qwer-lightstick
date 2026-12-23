# QWER 手燈調色器（iOS Web Bluetooth + 模擬除錯版）

🌐 **線上網址（iPhone 請用 Bluefy 開啟）：** https://chenrex99-bit.github.io/qwer-lightstick/

零建置、純前端（HTML / CSS / JS）的 QWER 官方手燈控制與 BLE 協定探測工具，核心解決**「原廠沒有黃色選項／沒有官方 App」**的問題。

- **現在就能玩**：免安裝 Node / Python，雙擊 `index.html` 即可在瀏覽器中使用**模擬手燈模式**預覽擴音器手燈效果、一鍵亮黃燈、自由調色、燈效與逆向練習。
- **拿到實體手燈即用**：部署到 HTTPS 後，在 iPhone 上用免費 App **Bluefy - Web BLE Browser** 打開即可直連真實手燈藍牙。

## 目錄結構

```text
qwer-lightstick/
├── index.html          # 主介面（3 Tab：調色 / 協定探測 / 使用指南）
├── styles.css          # iOS 深色玻璃擬態風格與光暈動畫
├── manifest.json       # PWA 設定（內嵌黃色擴音器圖示）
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
5. 一旦亮起黃燈，點擊 **手燈亮黃燈了！鎖定此協定**，以後就能在 **調色** Tab 一鍵亮黃燈與自由調色了！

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

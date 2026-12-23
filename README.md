# QWER 手灯调色器（iOS Web Bluetooth + 模拟调试版）

零构建、纯前端（HTML / CSS / JS）的 QWER 官方手灯控制与 BLE 协议探测工具，核心解决**“原厂没有黄色选项 / 没有官方 App”**的问题。

- **现在就能玩**：无需安装 Node / Python，双击 `index.html` 即可在浏览器中使用**模拟手灯模式**预览扩音器手灯效果、一键亮黄灯、自由调色、灯效与逆向练习。
- **拿到实体手灯即用**：部署到 HTTPS 后，在 iPhone 上用免费 App **Bluefy - Web BLE Browser** 打开即可直连真实手灯蓝牙。

## 目录结构

```text
qwer-lightstick/
├── index.html          # 主界面（3 Tab：调色 / 协议探测 / 使用指南）
├── styles.css          # iOS 深色玻璃拟态风格与光晕动画
├── manifest.json       # PWA 配置（内联黄色扩音器图标）
├── start-local.ps1     # Windows 零依赖本地静态服务器（用于 localhost 测蓝牙）
├── js/
│   ├── protocols.js    # BLE 常见灯控/应援棒协议库、校验算法、自定义模板编译器
│   ├── color-wheel.js  # 高清 Canvas HSV 触控调色盘与颜色换算工具
│   ├── ble-adapter.js  # 统一蓝牙适配层（Mock 模拟器 + 真实 Web Bluetooth 串行防阻塞队列）
│   └── app.js          # 状态持久化、UI 控制、黄灯协议探测器、日志与自测
└── README.md
```

## 1. Windows 本地预览与调试

### 方式 A：快速预览模拟模式
直接双击打开 `index.html` 即可预览完整界面与模拟手灯。

### 方式 B：开启 `http://localhost:8080/` 调试真实蓝牙
在当前目录打开 PowerShell 运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\start-local.ps1
```

然后用 Chrome 或 Edge 打开 `http://localhost:8080/`（`localhost` 属于安全上下文，可直接调用 Web Bluetooth）。

## 2. 在 iPhone 上连接真实 QWER 手灯

iOS 自带 Safari 不支持 Web Bluetooth，需要通过免费浏览器 **Bluefy** 访问：

1. 将整个 `qwer-lightstick` 文件夹上传到 **GitHub Pages** 或 **Cloudflare Pages**（拖拽部署，免费获取 `https://` 地址）。
2. 在 iPhone App Store 安装 **Bluefy - Web BLE Browser**。
3. 用 **Bluefy** 打开你部署好的 `https://` 链接，并允许蓝牙权限。
4. 点击右上角切到 **真实BLE** 模式。

## 3. 拿到实体 QWER 手灯后的 5 步调通流程

1. 装入 **3 节全新 AAA 碱性电池**，长按手灯按键进入蓝牙配对模式（通常会蓝灯快闪）。
2. 用免费 App **nRF Connect** 扫描并连接手灯，记下带 `Write` 属性特征所在的 **Service UUID**（例如 `6e400001-...` 或 `FFE0`）。
3. 打开本页面 **协议探测** Tab，将 Service UUID 填入 **自定义 Service UUID**，点击右上角 **连接** 并锁定可写特征。
4. 点击 **顺序探测下一协议**，逐个发送纯黄（`#FFFF00`）测试帧，每次点击观察手灯是否变黄。
5. 一旦亮起黄灯，点击 **手灯亮黄灯了！锁定此协议**，以后就能在 **调色** Tab 一键亮黄灯与自由调色了！

> **提前演练**：在没有实体手灯时，你可以在「协议探测」Tab 打开 **模拟逆向练习模式**，再点「连接」→「顺序探测下一协议」，体验完整的找协议流程。

## 4. 如果 8 种常见协议都未触发亮灯

- 在「协议探测」将 **GATT 写入方式** 切换为 `强制 WriteWithResponse` 再重试。
- 点击 **复制日志**，把枚举出的 GATT Service/Characteristic UUID 和 TX/RX 日志发出来，我可以帮你分析握手指令与协议帧，直接写入自定义模板。

## 5. 内置自测

在浏览器开发者工具 Console 中运行：

```js
window.QWER.selfTest()
```

会校验 UUID 规范化、Hex 解析、校验位计算、模板编译、全部内置协议的黄灯编码及 HSV/RGB 颜色换算。

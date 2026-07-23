# 豆米

豆米是一款面向 Windows 10/11 的轻量桌面待办日历。它使用 macOS Tahoe 风格的三栏日历与液态玻璃界面，并在事项开始和即将结束时显示中央置顶提醒。

## 已实现功能

- 月视图、当天 24 小时时间轴、未来单次待办和 15 分钟吸附拖动。
- 多套日常计划模板，可按星期启用，并支持首次可用、固定时间和手动开始。
- 日常周期结束或取消后可在当天再次开始；进行中重复点击保持幂等，不会生成重复事项。
- 日常事项支持跨午夜、拖动、编辑与删除，并可选择“仅本次”或“本次及以后”。
- 开始时“了解”，结束前十分钟“顺延 / 逾期 / 已完成”，最终弹窗 60 秒超时自动记为逾期。
- 关机或应用退出期间错过的提醒会在下次启动补报，并通过数据库投递状态防止重复。
- 日常任务顺延会延长当前时间块，并整体移动同周期后续时间块。
- Windows 通知中心、托盘、单实例、登录自启、深浅色主题、减少透明度和减少动态效果。
- 主窗口和提醒窗口均按需创建；关闭到托盘后只保留 Rust 调度进程。
- 月历工具栏实时显示系统本地时间、日期和时区；系统时区变化或窗口重新激活后会自动校准。
- 解锁、睡眠恢复和系统时间变化会立即唤醒原生调度器；长期后台不保留额外 WebView。

## 技术结构

- `src/`：React 19、TypeScript、日历界面、提醒界面和类型安全 API。
- `src-tauri/src/db.rs`：SQLite 迁移、事务、日程、模板、提醒与活动记录。
- `src-tauri/src/scheduler.rs`：下一截止时间调度、低频核对、补报和提醒队列。
- `src-tauri/src/commands.rs`：Tauri 命令、Windows 通知和按需窗口生命周期。

本地数据保存在 `%LOCALAPPDATA%\com.tahoetodo.chengri\chengri.sqlite3`。应用不需要账户，也不会上传日程数据。

## 获取与安装

最新 Windows x64 安装包发布在 [GitHub Releases](https://github.com/joker-t123/doumi-todo/releases/latest)。

- 支持 Windows 10/11 x64。
- 安装程序使用当前用户模式，不需要管理员权限。
- 电脑需要 Microsoft Edge WebView2 Runtime；缺少时安装程序会自动引导下载。
- 当前安装包未使用代码签名证书，首次运行可能出现 Windows SmartScreen 提示；请确认下载来源和 Release 中的 SHA-256 后再运行。

## 开发环境

- Node.js 20 或更高版本与 npm。
- Rust stable、Cargo、rustfmt 和 Clippy。
- Visual Studio Build Tools 2022 的 MSVC C++ 工具链与 Windows SDK。
- WebView2 Runtime（开发和运行桌面窗口需要）。

## 开发命令

```powershell
npm install
npm run dev
npm run build
npm test
npm run lint
npm run format:check

$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
cargo test --manifest-path .\src-tauri\Cargo.toml
cargo fmt --manifest-path .\src-tauri\Cargo.toml --check
cargo clippy --manifest-path .\src-tauri\Cargo.toml --all-targets --all-features -- -D warnings
npm run tauri dev
npm run tauri build
```

## 资源占用

在本项目测试机的 Release 版本中，使用 `--background` 启动且没有打开窗口时，实测约为 2.8 MB 私有内存、12.8 MB 工作集。关闭主窗口回到托盘后，WebView2 进程会退出，后台私有内存约为 5.2 MB。

主窗口打开时需要系统 WebView2。其多进程内存由当前 WebView2 Runtime 决定，明显高于纯 Rust 后台；因此低内存策略重点保证长期托盘常驻阶段不保留 WebView。

## 打包产物

执行 `npm run tauri build` 后，NSIS 安装包位于：

`src-tauri\target\release\bundle\nsis\豆米_0.1.0_x64-setup.exe`

## 许可证

本项目使用 [MIT License](LICENSE) 开源。

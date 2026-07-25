# 豆米

豆米 0.2.0 是一款面向 Windows 10/11 的轻量桌面待办日历。它使用克制的渐变流体背景与液态玻璃界面，同时支持“占用一段时间的日程”和“在明确时刻弹窗的时间点提醒”。

## 已实现功能

- 月视图、当天 24 小时时间轴、未来单次待办和 15 分钟吸附拖动。
- 多套日常计划模板，可按星期启用，并支持首次可用、固定时间和手动开始。
- 日常周期结束或取消后可在当天再次开始；进行中重复点击保持幂等，不会生成重复事项。
- 日常事项支持跨午夜、拖动、编辑与删除，并可选择“仅本次”或“本次及以后”。
- 时间段日程支持每天、工作日、周末、单周末和任意星期组合；未来发生会直接投影到月历，修改或删除时可选择“仅本次 / 本次及以后 / 整个系列”。
- “全部日程”统一展示提醒与待办，支持直接完成或跳过；跳过只影响当前 occurrence，不会停止后续重复计划。
- 开始时“滑动了解”，结束前十分钟“顺延 / 逾期 / 已完成”，最终弹窗 60 秒超时自动记为逾期。
- 关机或应用退出期间错过的提醒会在下次启动补报，并通过数据库投递状态防止重复。
- 日常任务顺延会延长当前时间块，并整体移动同周期后续时间块。
- Windows 通知中心、托盘、单实例、登录自启、深浅色主题、减少透明度和减少动态效果。
- 主窗口和提醒窗口均按需创建；关闭到托盘后只保留 Rust 调度进程。
- 月历工具栏实时显示系统本地时间、日期和时区；系统时区变化或窗口重新激活后会自动校准。
- 新建入口先选择“日程”或“提醒”；时间点提醒支持一次、每天、工作日、周末、单周末、任意星期组合，以及时间窗口内按分钟间隔重复。
- 日期、时间、持续时长和提醒间隔使用滚轮选择器；日常计划支持可选结束日期，到期后不再生成新的计划 occurrence。
- 时间点提醒弹出置顶窗口，向右滑动“滑动完成”会记录一次完成；支持 5/10/30 分钟稍后提醒，60 秒默认超时记为错过。
- 时间点提醒历史保留每次完成、错过和稍后提醒，不会因编辑或归档提醒定义而删除历史 occurrence。
- 首页月历显示提醒数量标记，右侧今日总览显示下一次提醒与完成/错过摘要；支持深浅色、减少透明度、减少动态效果和高对比度。
- 通知记录支持按完成、错过和稍后提醒筛选，并可勾选清理或经二次确认清空全部展示记录，不会删除调度历史。
- 解锁、睡眠恢复和系统时间变化会立即唤醒原生调度器；长期后台不保留额外 WebView。
- 应用使用蓝绿“双圆孔日历”品牌图标，并同步提供桌面、任务栏、托盘和安装包所需资源。

## 技术结构

- `src/`：React 19、TypeScript、日历界面、提醒界面和类型安全 API。
- `src-tauri/src/db.rs`：SQLite v5 无损迁移、事务、日程、模板、时间点提醒 occurrence、跳过状态与活动记录隔离。
- `src-tauri/src/schedule_series.rs` 与 `schedule_series_db.rs`：重复日程规则、未来投影、系列拆分和单次排除。
- `src-tauri/src/point_reminders.rs`：本地系统时区下的一次、重复和间隔规则计算。
- `src-tauri/src/scheduler.rs`：下一截止时间调度、补报、两类提醒队列和置顶窗口投递。
- `src-tauri/src/commands.rs`：Tauri 命令、Windows 通知和按需窗口生命周期。

本地数据保存在 `%LOCALAPPDATA%\com.tahoetodo.chengri\chengri.sqlite3`。应用不需要账户，也不会上传日程数据。

## 获取与安装

豆米 0.2.0 的 Windows x64 安装包可在 [GitHub Releases](https://github.com/joker-t123/doumi-todo/releases/latest) 获取。Release 页面同时提供文件大小和 SHA-256，请在运行前核对。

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

`src-tauri\target\release\bundle\nsis\豆米_0.2.0_x64-setup.exe`

## 许可证

本项目使用 [MIT License](LICENSE) 开源。

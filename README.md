# tutu for Safari

在 Mac 的 Safari 里整理自己的 X 关注名单。扫描后可按回关关系筛选、搜索，保留白名单，再对勾选的账号执行取关。

**[一键下载 Mac 安装包](https://github.com/tutuccc/tutu-safari/releases/latest/download/tutu.dmg)** · [版本记录](https://github.com/tutuccc/tutu-safari/releases)

## 安装与启用

发行包适用于 Apple 芯片的 Mac，最低系统版本为 macOS 15。本地测试版采用 ad hoc 签名。

1. 打开下载的 DMG，把 **tutu** 拖入「应用程序」并打开一次。
2. 在 Safari「设置 → 高级」启用网页开发者功能，然后在「开发者」中勾选「允许未签名的扩展」。完全退出并再次启动 Safari 后需要重新允许。
3. 在「扩展」中启用 **tutu**，登录 x.com，按 Safari 提示允许它访问该网站。
4. 点工具栏的手写 tutu 图标，选择「扫描关注列表」，再点「查看名单」。

## 用法

- **核对关系**。侧栏分为全部账号、未回关、已回关、回关未知等类别。搜索支持名称和用户名。
- **勾选范围**。表头复选框只选择当前页。「选择全部结果」覆盖当前筛选的所有页。执行前核对已选人数。
- **保留账号**。在「设置 → 保留关注的账号」中填写用户名，空格或换行分隔。默认启用取关前确认。
- **执行与停止**。默认操作间隔 2–3 秒，可在设置中调整。保持执行任务的 X 标签页打开，弹窗和名单页都可以停止任务。已完成的取关会保留。
- **数据**。名单和设置保存在浏览器扩展存储中。读取名单和执行已选操作需要访问 X；头像如有显示，从 X 的图片域名加载。本项目与 X、Apple 无隶属关系。

## 从源码构建

使用支持本仓库工程格式的 Xcode。当前发行包使用 Xcode 27.2 构建。打开 `tutu.xcodeproj`，选择 `tutu` scheme 和 My Mac，或在仓库根目录运行：

```sh
xcodebuild -project tutu.xcodeproj -scheme tutu -configuration Release -derivedDataPath build CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= build
```

成品位于 `build/Build/Products/Release/tutu.app`。使用 Node.js 运行任务状态和取消操作的回归测试：

```sh
node Tests/jobs.cjs
```

## 许可

项目代码使用 [MIT 许可证](LICENSE)。tutu 手写字标、应用图标及第三方图形素材的范围见 [素材说明](ASSETS.md)。

# 余烬旅人 · 杀戮尖塔2 mod

把《余烬旅人》的角色、卡牌、遗物，以及营火精简、商店借款搬进杀戮尖塔2，最终发布到 Steam 创意工坊。设计和数值照搬网页版当前版本。

当前是**工具链测试版**：只有一张测试牌「点燃」（拾灰者初始牌），放在静默猎手的卡池里，卡图用网页版的焚烧流派卡面。燃烧暂时用游戏自带的中毒代替。

## 接入方式

参考 [YuuLuo/spire-advisor](https://github.com/YuuLuo/spire-advisor)：

- 单个 .NET 9 程序集 `EmberTraveler.dll`，编译时引用游戏自带的 `sts2.dll`、`GodotSharp.dll`、`0Harmony.dll`（见 [refs/README.md](refs/README.md)，不提交）。
- 清单 `EmberTraveler.json` 由游戏的 ModManager 读取，`[ModInitializer("Init")]` 标记入口。
- 内容用游戏官方的 `ModHelper.AddModelToPool` 加入卡池；游戏会自动发现 mod 程序集里的 `CardModel` 子类。
- 暂不打包 `.pck`，文本通过 Harmony 在游戏装载文本表时合并进去（`src/Localization/ModLoc.cs`）。
- 图片放在 mod 文件夹的 `art/` 里，运行时读取（`src/Art/ModArt.cs`）。`art/` 由 `python3 sts2-mod/scripts/prepare_art.py` 从网页版 `public/art` 生成：角色立绘裁掉空白转 PNG，流派卡面裁成 1000×760。
- 不依赖 BaseLib。

目标游戏版本：v0.114.0。

## 编译

需要 .NET SDK 9 或更高版本。

```sh
cd sts2-mod
dotnet build -c Release
```

输出在 `sts2-mod/dist/EmberTraveler/`（`EmberTraveler.dll`、`EmberTraveler.json` 和 `art/`）。

## 安装（macOS）

```sh
sh sts2-mod/scripts/install_mac.sh
```

脚本把 `dist/EmberTraveler/` 复制到 `SlayTheSpire2.app/Contents/MacOS/mods/EmberTraveler/`。游戏不在默认 Steam 库时加 `--app /路径/SlayTheSpire2.app`；卸载用 `--uninstall`。

启动游戏后在 设置 → Mods 里启用，第一次启用需要重启。第一次以 mod 模式启动时，游戏会把原来的存档单独复制一份，原存档不受影响。

## 验证测试牌

1. 卡牌图鉴 → 静默猎手，能找到「点燃」，卡图是焚烧流派卡面。
2. 开一局，进战斗后按 <kbd>`</kbd> 打开控制台，输入 `card EMBER_IGNITE`，手牌里出现「点燃」，能打出：造成 7 伤害、给予 3 层中毒，然后消耗。

## 结构

```
sts2-mod/
├── EmberTraveler.csproj   # 编译配置，编译后整理到 dist/
├── EmberTraveler.json     # mod 清单
├── art/                   # 角色立绘和流派卡面（由 prepare_art.py 生成）
├── refs/                  # 游戏程序文件（不提交）
├── scripts/
│   ├── install_mac.sh     # macOS 安装/卸载
│   └── prepare_art.py     # 从网页版美术生成 art/
└── src/
    ├── Entry.cs           # 入口：打补丁、注册内容
    ├── Art/               # 运行时读图
    ├── Cards/             # 卡牌
    └── Localization/      # 中英文文本
```

# 余烬旅人 · 杀戮尖塔2 mod

把《余烬旅人》的角色、卡牌、遗物，以及营火精简、商店借款搬进杀戮尖塔2，最终发布到 Steam 创意工坊。设计和数值照搬网页版当前版本。

当前是**测试版 0.2.0**：可玩角色「拾灰者」。

- 生命 66、金币 80，初始牌组：打击×4、防御×4、点燃、拾取；初始遗物「拾灰者的铃」。数值照搬网页版。
- 燃烧、余烬做成独立能力，规则同网页版（燃烧：自己回合开始时受到等于层数的无视格挡伤害，然后减 1 层）。
- 战斗立绘用网页版的 `char_picker`（翻转成朝右），卡图用流派卡面。
- 选人界面、营火、商店、能量图标、能力和遗物图标暂用原版素材占位。

## 接入方式

参考 [YuuLuo/spire-advisor](https://github.com/YuuLuo/spire-advisor)：

- 单个 .NET 9 程序集 `EmberTraveler.dll`，编译时引用游戏自带的 `sts2.dll`、`GodotSharp.dll`、`0Harmony.dll`（见 [refs/README.md](refs/README.md)，不提交）。
- 清单 `EmberTraveler.json` 由游戏的 ModManager 读取，`[ModInitializer("Init")]` 标记入口。
- 内容用游戏官方的 `ModHelper.AddModelToPool` 加入卡池；游戏会自动发现 mod 程序集里的 `CardModel` 子类。
- 暂不打包 `.pck`，文本通过 Harmony 在游戏装载文本表时合并进去（`src/Localization/ModLoc.cs`）。
- 图片放在 mod 文件夹的 `art/` 里，运行时读取（`src/Art/ModArt.cs`）。`art/` 由 `python3 sts2-mod/scripts/prepare_art.py` 从网页版 `public/art` 生成：角色立绘裁掉空白转 PNG，流派卡面裁成 1000×760。
- 依赖 [BaseLib](https://github.com/Alchyr/BaseLib-StS2)（自定义角色、卡池、能力等）：编译时用 NuGet 包，运行时由游戏加载玩家安装的 BaseLib mod（清单里声明了依赖）。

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

## 试玩

需要先装 BaseLib（创意工坊订阅，或从它的 GitHub releases 下载放进 mods）。

1. 选人界面出现「拾灰者」（头像暂用铁甲战士的），选它开一局。
2. 战斗里显示拾灰者立绘；开场所有敌人带 2 层燃烧；手牌是打击、防御、点燃、拾取，卡面是流派卡面。
3. 控制台（<kbd>`</kbd>）里的卡牌 ID 带 mod 前缀，例如 `card EMBERTRAVELER-PICKER_IGNITE`。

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
    ├── Character/         # 角色与卡池、遗物池、药水池
    ├── Powers/            # 燃烧、余烬
    ├── Relics/            # 遗物
    └── Localization/      # 中英文文本（Texts.cs 登记全部文本）
```

#!/bin/sh
# 把编译好的余烬旅人 mod 装进 macOS 上的杀戮尖塔2。
# 只会新建或替换 <SlayTheSpire2.app>/Contents/MacOS/mods/EmberTraveler，不动其他 mod 和存档。
# 用法：sh sts2-mod/scripts/install_mac.sh [--app /路径/SlayTheSpire2.app]
#       sh sts2-mod/scripts/install_mac.sh --uninstall
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
MOD_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SRC_MOD="$MOD_DIR/dist/EmberTraveler"
DEFAULT_APP="$HOME/Library/Application Support/Steam/steamapps/common/Slay the Spire 2/SlayTheSpire2.app"
APP_PATH="${STS2_APP:-$DEFAULT_APP}"
UNINSTALL=0

while [ $# -gt 0 ]; do
    case "$1" in
        --app) APP_PATH="$2"; shift 2 ;;
        --uninstall) UNINSTALL=1; shift 1 ;;
        -h|--help)
            echo "用法: $0 [--app /路径/SlayTheSpire2.app] [--uninstall]"
            exit 0
            ;;
        *) echo "未知参数: $1" >&2; exit 2 ;;
    esac
done

if [ ! -d "$APP_PATH/Contents/MacOS" ]; then
    echo "找不到游戏：$APP_PATH" >&2
    echo "如果游戏装在别的 Steam 库，用 --app 指定 SlayTheSpire2.app 的位置。" >&2
    exit 1
fi

TARGET_DIR="$APP_PATH/Contents/MacOS/mods/EmberTraveler"

if [ "$UNINSTALL" = 1 ]; then
    rm -rf -- "$TARGET_DIR"
    echo "已卸载：$TARGET_DIR"
    exit 0
fi

if [ ! -f "$SRC_MOD/EmberTraveler.dll" ] || [ ! -f "$SRC_MOD/EmberTraveler.json" ]; then
    echo "没找到编译好的 mod：$SRC_MOD（先运行 dotnet build，或从仓库拉取 dist）" >&2
    exit 1
fi

RELEASE_INFO="$APP_PATH/Contents/Resources/release_info.json"
if [ -f "$RELEASE_INFO" ]; then
    echo "游戏版本：$(grep -Eo '"version"[[:space:]]*:[[:space:]]*"[^"]*"' "$RELEASE_INFO" | head -1)"
fi

mkdir -p -- "$TARGET_DIR"
rm -rf -- "$TARGET_DIR"
mkdir -p -- "$TARGET_DIR"
cp -R -- "$SRC_MOD/." "$TARGET_DIR/"
echo "已安装到：$TARGET_DIR"
echo "启动游戏后在 设置 → Mods 里启用「余烬旅人」，第一次启用需要重启游戏。"

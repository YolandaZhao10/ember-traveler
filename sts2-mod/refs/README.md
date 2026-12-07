# 编译用的游戏程序文件（不提交）

把本机杀戮尖塔2安装目录里的这几个文件复制到这里：

- `sts2.dll`
- `GodotSharp.dll`
- `0Harmony.dll`
- `release_info.json`（用来核对游戏版本）

macOS 上可以直接运行：

```sh
mkdir -p sts2-mod/refs && find ~/Library/"Application Support"/Steam/steamapps/common/"Slay the Spire 2" \
  \( -name sts2.dll -o -name GodotSharp.dll -o -name 0Harmony.dll -o -name release_info.json \) \
  -exec cp {} sts2-mod/refs/ \;
```

这些文件属于游戏本身，只用于编译期引用；运行时游戏加载它自己的版本。也可以用 `dotnet build -p:Sts2RefsDir=<路径>` 指向别处。

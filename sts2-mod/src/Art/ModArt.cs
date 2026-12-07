using System;
using System.Collections.Generic;
using System.IO;
using Godot;

namespace EmberTraveler.Art;

/// <summary>
/// 运行时从 mod 文件夹里的 art/ 读图片（不打包 .pck），转成游戏能用的贴图并缓存。
/// 图片由 scripts/prepare_art.py 从网页版 public/art 生成。
/// </summary>
public static class ModArt
{
    private static readonly Dictionary<string, Texture2D?> Cache = new();

    public static string ModDir { get; } = Path.GetDirectoryName(typeof(ModArt).Assembly.Location) ?? "";

    /// <summary>流派卡面，例如 "cinder" → art/cards/cinder.jpg。</summary>
    public static Texture2D? CardPortrait(string archetype) => Load(Path.Combine("cards", archetype + ".jpg"));

    /// <summary>角色立绘，例如 "picker" → art/characters/picker.png，按需要缩放到指定高度。</summary>
    public static Texture2D? Character(string id, float height) => Load(Path.Combine("characters", id + ".png"), height);

    public static Texture2D? Load(string relativePath, float height = 0f)
    {
        string cacheKey = height > 0f ? $"{relativePath}@{height}" : relativePath;
        if (Cache.TryGetValue(cacheKey, out Texture2D? cached))
        {
            return cached;
        }
        Texture2D? texture = null;
        string fullPath = Path.Combine(ModDir, "art", relativePath);
        try
        {
            if (File.Exists(fullPath))
            {
                Image image = Image.LoadFromFile(fullPath);
                if (height > 0f && image.GetHeight() > height)
                {
                    int width = Mathf.RoundToInt(image.GetWidth() * height / image.GetHeight());
                    image.Resize(width, Mathf.RoundToInt(height), Image.Interpolation.Lanczos);
                }
                texture = ImageTexture.CreateFromImage(image);
            }
            else
            {
                GD.PrintErr("[EmberTraveler] 找不到图片: " + fullPath);
            }
        }
        catch (Exception e)
        {
            GD.PrintErr($"[EmberTraveler] 读取图片失败 {fullPath}: {e.Message}");
        }
        Cache[cacheKey] = texture;
        return texture;
    }
}

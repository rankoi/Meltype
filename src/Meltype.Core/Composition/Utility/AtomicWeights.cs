// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi

using System.Globalization;

namespace Meltype.Composition.Utility;

/// <summary>
/// 分子量 (MW)・式量 (FW) を計算するときの原子量。
/// 既定は同梱の dictionaries/atomic-weights.txt (tools/make-atomic-weights.mjs が作る)。
/// データフォルダーの atomic-weights.csv に「元素記号,原子量」で書いたものが既定に代わって使われる。
/// キー処理中に読まないため、設定の反映は Meltype の起動から (そのほうが再起動まで待つ以外の状態を持たない)。
/// </summary>
internal static class AtomicWeights
{
    private static readonly Lazy<IReadOnlyDictionary<string, decimal>> Shared = new(Build);

    /// <summary>いま使う原子量 (既定 + データフォルダーの上書き)。</summary>
    public static IReadOnlyDictionary<string, decimal> Current => Shared.Value;

    /// <summary>atomic-weights.txt («元素記号&lt;Tab&gt;原子量» の本文) から表を作る。純粋な関数なのでテストできる。</summary>
    public static Dictionary<string, decimal> ParseDefaults(string text)
    {
        var weights = new Dictionary<string, decimal>(StringComparer.Ordinal);
        foreach (var line in Libraries.Lexicon.DictionarySource.DataLines(text))
            if (line.Split('\t') is [{ Length: > 0 } symbol, var value] &&
                decimal.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var weight) && weight > 0)
                weights[symbol] = weight;

        return weights;
    }

    /// <summary>データフォルダーの atomic-weights.csv («元素記号,原子量」。タブと全角カンマも許す) を defaults に上書きする。読めない行と知らない元素記号は飛ばす。</summary>
    public static void ApplyOverrides(string text, Dictionary<string, decimal> defaults)
    {
        foreach (var line in Libraries.Lexicon.DictionarySource.DataLines(text))
        {
            var parts = line.Split([',', '，', '\t'], 2);
            if (parts.Length != 2) continue;
            var symbol = parts[0].Trim();
            // 同梱の表に無い元素記号を上書きされても、そこから計算した数は確かめられないので足さない
            if (decimal.TryParse(parts[1].Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var weight) && weight > 0 && defaults.ContainsKey(symbol))
                defaults[symbol] = weight;
        }
    }

    private static Dictionary<string, decimal> Build()
    {
        var weights = ParseDefaults(Libraries.Lexicon.DictionarySource.ReadEmbedded("atomic-weights.txt"));
        Config.DataFile.LoadUserText(Config.AppPaths.DataDirectory, Config.AppPaths.AtomicWeightFileName, "原子量の設定", text => ApplyOverrides(text, weights));
        return weights;
    }
}

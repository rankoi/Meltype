// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi

using System.Globalization;

namespace Meltype.Composition.Utility;

/// <summary>
/// 表示用の化学式 (C₆H₆・(CH₃COO)₂Ca・CuSO₄·5H₂O など) を元素ごとの原子数に直す。
/// 下付きの数字はそのまま数字として読む。読めない文字・形があれば null を返し、間違った数を生まない。
/// 同じ文法を tools/make-chemical-compounds.mjs の countAtoms にも持っている (辞書を作る側の自查と同じ目で確かめるため)。
/// </summary>
internal static class ChemicalFormula
{
    /// <summary>元素記号 → 原子数。読めない式は null。</summary>
    public static IReadOnlyDictionary<string, int>? CountAtoms(string formula)
    {
        // 下付きの数字を ASCII に、中点の別形 (· や半角) を ・ に寄せる。それ以外は表示のまま
        var text = new string(formula.Select(static c => c is >= '₀' and <= '₉'
            ? (char)(c - '₀' + '0')
            : c is '·' or '･' ? '・' : c).ToArray());

        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        var at = 0;
        if (ReadSequence(text, ref at, counts) < 1) return null; // 何も読めない式 (空・壊れた式) は null
        while (at < text.Length && text[at] == '・')
        {
            // ・ のうしろは水和物など。「数字 + その後ろの式全体」なので、この区間だけを別表に読んでから掛ける
            at++;
            if (!ReadTimes(text, ref at, out var times)) return null;
            var section = new Dictionary<string, int>(StringComparer.Ordinal);
            if (ReadSequence(text, ref at, section) < 1) return null;
            foreach (var (symbol, count) in section) counts[symbol] = (counts.TryGetValue(symbol, out var n) ? n : 0) + count * times;
        }

        return counts;
    }

    /// <summary>原子数の表を原子量で重み付けした値。知らない元素記号があれば null (ない数を作らない)。内部では丸めない。</summary>
    public static decimal? Weight(IReadOnlyDictionary<string, int> atoms, IReadOnlyDictionary<string, decimal> weights)
    {
        var mass = 0m;
        foreach (var (symbol, count) in atoms)
        {
            if (!weights.TryGetValue(symbol, out var weight)) return null;
            mass += weight * count;
        }

        return mass;
    }

    /// <summary>表示する数。多くの化学書と同じように小数第 2 位まで丸め、末尾の 0 は落とす。計算の内部精度はここに影響しない。</summary>
    public static string FormatWeight(decimal mass)
    {
        var rounded = Math.Round(mass, 2, MidpointRounding.AwayFromZero);
        return rounded.ToString("0.00", CultureInfo.InvariantCulture).TrimEnd('0').TrimEnd('.');
    }

    /// <summary>'・' か終端まで、要素と括りを並べた式を読んで counts に足す。読んだ単位の数 (壊れていれば -1)。</summary>
    private static int ReadSequence(string text, ref int at, Dictionary<string, int> counts)
    {
        var units = 0;
        while (at < text.Length && text[at] != '・')
        {
            if (!ReadUnit(text, ref at, counts)) return -1;
            units++;
        }

        return units;
    }

    /// <summary>要素 (Cl など) か括り ((CH₃)₂ など) を 1 つ読んで counts に足す。壊れていれば false。</summary>
    private static bool ReadUnit(string text, ref int at, Dictionary<string, int> counts)
    {
        if (text[at] is '(' or '[')
        {
            var close = text[at] == '(' ? ')' : ']';
            var inner = new Dictionary<string, int>(StringComparer.Ordinal);
            at++;
            if (ReadSequenceTo(text, ref at, inner, close) < 1 || at >= text.Length || text[at] != close) return false; // () を空にしない・閉じない形は壊れた式
            at++;
            if (!ReadTimes(text, ref at, out var times)) return false;
            foreach (var (symbol, count) in inner) counts[symbol] = (counts.TryGetValue(symbol, out var n) ? n : 0) + count * times;
            return true;
        }

        if (text[at] is not (>= 'A' and <= 'Z')) return false;
        // 大文字が並ぶときは別の要素 (HCl = H と Cl)。小文字は必ず前の大文字の一部として読む
        var element = at + 1 < text.Length && text[at + 1] is >= 'a' and <= 'z' ? text.Substring(at, 2) : text[at].ToString();
        at += element.Length;
        if (!ReadTimes(text, ref at, out var unitTimes)) return false;
        counts[element] = (counts.TryGetValue(element, out var existing) ? existing : 0) + unitTimes;
        return true;
    }

    private static int ReadSequenceTo(string text, ref int at, Dictionary<string, int> counts, char stop)
    {
        var units = 0;
        while (at < text.Length && text[at] != stop && text[at] != '・')
        {
            if (!ReadUnit(text, ref at, counts)) return -1;
            units++;
        }

        return units;
    }

    /// <summary>直後の数字を読む。無いときは 1 倍。"0" は数の書き方として壊れているので false。</summary>
    private static bool ReadTimes(string text, ref int at, out int times)
    {
        var start = at;
        var value = 0;
        while (at < text.Length && text[at] is >= '0' and <= '9')
        {
            value = value * 10 + (text[at] - '0');
            at++;
        }

        times = at == start ? 1 : value;
        return times > 0;
    }
}

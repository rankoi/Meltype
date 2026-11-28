// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi

using System.Text;
using Meltype.Libraries.Lexicon;

namespace Meltype.Composition.Utility;

/// <summary>
/// 物質名の読みから化学式を出す (えんかなとりうむ → NaCl)。辞書 dictionaries/chemical-compounds.txt は
/// tools/make-chemical-compounds.mjs が作る。
/// 同じ読みに複数の化合物があるもの (酸化銅など) は絞り込まず、辞書の順に並べる。
/// MW・FW の数は実行時に AtomicWeights から計算する。その値は利用者が変えられるので、候補を学習させない。
/// </summary>
internal sealed class CompoundConversion : IUtilityConversion
{
    private enum Kind
    {
        Mw,
        Fw,
    }

    private sealed record Entry(Kind Kind, string Primary, IReadOnlyList<string> Alternates);

    private static readonly Lazy<Dictionary<string, List<Entry>>> Compounds = new(Load);

    public UtilityCandidates? Convert(UtilityInput input) =>
        input.Reading is { } reading && CandidatesFor(reading, AtomicWeights.Current) is { Count: > 0 } candidates
            ? new UtilityCandidates(candidates, UtilityPlacement.Append) // MW・FW が利用者の設定で変わるため、選んでも覚えない
            : null;

    /// <summary>読みに対する候補。辞書の行ごとに「式」「式 (MW=数)」「式 (FW=数)」を順に並べ、同じ行の別の表記 (示性式など) は数を添えず後に足す。原子量が引けない元素を含む式は数を添えない。</summary>
    public static IReadOnlyList<string>? CandidatesFor(string reading, IReadOnlyDictionary<string, decimal> weights)
    {
        if (!Compounds.Value.TryGetValue(Normalize(reading), out var entries)) return null;
        var found = new List<string>();
        void Add(string candidate)
        {
            if (!found.Contains(candidate, StringComparer.Ordinal)) found.Add(candidate);
        }

        foreach (var entry in entries)
        {
            Add(entry.Primary);
            var atoms = ChemicalFormula.CountAtoms(entry.Primary);
            var mass = atoms is null ? null : ChemicalFormula.Weight(atoms, weights);
            if (mass is not null)
                Add($"{entry.Primary} ({(entry.Kind == Kind.Mw ? "MW" : "FW")}={ChemicalFormula.FormatWeight(mass.Value)})");
            foreach (var alternate in entry.Alternates) Add(alternate); // 同じ数の繰り返しにならないよう、別の表記には数を添えない
        }

        return found.Count > 0 ? found : null;
    }

    private static Dictionary<string, List<Entry>> Load()
    {
        var groups = new Dictionary<string, List<Entry>>(StringComparer.Ordinal);
        foreach (var line in DictionarySource.DataLines(DictionarySource.ReadEmbedded("chemical-compounds.txt")))
        {
            var fields = line.Split('\t');
            if (fields.Length != 3) throw new FormatException($"chemical-compounds.txt の行の欄が 3 つではない: {line}");
            var kind = fields[1] switch
            {
                "mw" => Kind.Mw,
                "fw" => Kind.Fw,
                _ => throw new FormatException($"chemical-compounds.txt のラベル「{fields[1]}」が mw・fw でない"),
            };
            var display = fields[2].Split(' ');
            if (!groups.TryGetValue(Normalize(fields[0]), out var entries)) groups[fields[0]] = entries = [];
            entries.Add(new Entry(kind, display[0], display.Skip(1).ToList()));
        }

        return groups;
    }

    /// <summary>
    /// 辞書と入力を同じ形に寄せる。空白を除き、カタカナをひらがなに直し、「すいさんか + カリウム」のように 「…化」の か が元素名の先頭とかぶる読みを 1 つにまとめる。
    /// MW・FW を添える語だけの引きなので、ほかの日本語に効かないことは気にしない。
    /// </summary>
    private static string Normalize(string reading)
    {
        var folded = new StringBuilder(reading.Length);
        foreach (var c in reading)
        {
            if (c is ' ' or '\u3000') continue; // 「かまんかん さんかりうむ」のように語を分けて打っても引けるようにする
            var kana = c is >= 'ァ' and <= 'ヺ' ? (char)(c - 0x60) : c; // カタカナを対応するひらがなに直す ('・' は範囲外のまま)
            if (kana == 'か' && folded.Length > 0 && folded[^1] == 'か') continue; // 重なった「かか」は 1 つとして引く (打ち方がどちらでも同じ行にたどりつく)
            folded.Append(kana);
        }

        return folded.ToString();
    }
}

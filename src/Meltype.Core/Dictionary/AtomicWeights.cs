// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi

using System.Text.Json;

namespace Meltype.Dictionary;

/// <summary>物質の質量計算に使う原子量。上書きはデータフォルダーの atomic-weights.json から読む。</summary>
internal sealed class AtomicWeights
{
    private static readonly Dictionary<string, decimal> Standard = new(StringComparer.Ordinal)
    {
        // NIST の標準原子量を計算用に 5 桁まで示す。標準原子量の無い元素は上書きが指定された場合だけ計算できる。
        // 出典: NIST, Atomic Weights and Isotopic Compositions for All Elements, https://physics.nist.gov/cgi-bin/Compositions/stand_alone.pl
        ["H"] = 1.0080m, ["He"] = 4.0026m, ["Li"] = 6.94m, ["Be"] = 9.0122m, ["B"] = 10.81m,
        ["C"] = 12.011m, ["N"] = 14.007m, ["O"] = 15.999m, ["F"] = 18.998m, ["Ne"] = 20.180m,
        ["Na"] = 22.990m, ["Mg"] = 24.305m, ["Al"] = 26.982m, ["Si"] = 28.085m, ["P"] = 30.974m,
        ["S"] = 32.06m, ["Cl"] = 35.45m, ["Ar"] = 39.95m, ["K"] = 39.098m, ["Ca"] = 40.078m,
        ["Sc"] = 44.956m, ["Ti"] = 47.867m, ["V"] = 50.942m, ["Cr"] = 51.996m, ["Mn"] = 54.938m,
        ["Fe"] = 55.845m, ["Co"] = 58.933m, ["Ni"] = 58.693m, ["Cu"] = 63.546m, ["Zn"] = 65.38m,
        ["Ga"] = 69.723m, ["Ge"] = 72.630m, ["As"] = 74.922m, ["Se"] = 78.971m, ["Br"] = 79.904m,
        ["Kr"] = 83.798m, ["Rb"] = 85.468m, ["Sr"] = 87.62m, ["Y"] = 88.906m, ["Zr"] = 91.222m,
        ["Nb"] = 92.906m, ["Mo"] = 95.95m, ["Ru"] = 101.07m, ["Rh"] = 102.91m, ["Pd"] = 106.42m,
        ["Ag"] = 107.87m, ["Cd"] = 112.41m, ["In"] = 114.82m, ["Sn"] = 118.71m, ["Sb"] = 121.76m,
        ["Te"] = 127.60m, ["I"] = 126.90m, ["Xe"] = 131.29m, ["Cs"] = 132.91m, ["Ba"] = 137.33m,
        ["La"] = 138.91m, ["Ce"] = 140.12m, ["Pr"] = 140.91m, ["Nd"] = 144.24m, ["Sm"] = 150.36m,
        ["Eu"] = 151.96m, ["Gd"] = 157.25m, ["Tb"] = 158.93m, ["Dy"] = 162.50m, ["Ho"] = 164.93m,
        ["Er"] = 167.26m, ["Tm"] = 168.93m, ["Yb"] = 173.05m, ["Lu"] = 174.97m, ["Hf"] = 178.49m,
        ["Ta"] = 180.95m, ["W"] = 183.84m, ["Re"] = 186.21m, ["Os"] = 190.23m, ["Ir"] = 192.22m,
        ["Pt"] = 195.08m, ["Au"] = 196.97m, ["Hg"] = 200.59m, ["Tl"] = 204.38m, ["Pb"] = 207.2m,
        ["Bi"] = 208.98m, ["Th"] = 232.04m, ["Pa"] = 231.04m, ["U"] = 238.03m,
    };

    private readonly string? _path;
    private readonly Config.FileStamp _stamp;
    private Dictionary<string, decimal> _overrides = new(StringComparer.Ordinal);

    private AtomicWeights(string? dataDirectory)
    {
        _path = dataDirectory is null ? null : Path.Combine(dataDirectory, FileName);
        _stamp = new Config.FileStamp(_path);
        Reload();
    }

    public const string FileName = "atomic-weights.json";

    public static AtomicWeights Load(string? dataDirectory) => new(dataDirectory);

    public decimal? Get(string symbol)
    {
        var overrides = Volatile.Read(ref _overrides);
        if (overrides.TryGetValue(symbol, out var value)) return value;
        return Standard.TryGetValue(symbol, out var standard) ? standard : null;
    }

    /// <summary>入力を待たせないよう、変更の確認とファイル読み込みはランタイムのタイマーから行う。</summary>
    public void Refresh()
    {
        if (_stamp.Changed) Reload();
    }

    private void Reload()
    {
        _stamp.Synced();
        if (_path is null || !File.Exists(_path))
        {
            Volatile.Write(ref _overrides, new(StringComparer.Ordinal));
            return;
        }

        Dictionary<string, decimal>? parsed = null;
        Config.DataFile.Load(_path, "原子量の上書き", content =>
        {
            using var document = JsonDocument.Parse(content, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
            if (document.RootElement.ValueKind != JsonValueKind.Object) throw new FormatException("JSON の最上位は元素記号と原子量の組を持つオブジェクトにしてください。");
            var values = new Dictionary<string, decimal>(StringComparer.Ordinal);
            foreach (var property in document.RootElement.EnumerateObject())
            {
                if (!Elements.Contains(property.Name) || property.Value.ValueKind != JsonValueKind.Number || !property.Value.TryGetDecimal(out var value) || value <= 0)
                    throw new FormatException($"元素記号「{property.Name}」または原子量が正しくありません。");
                values[property.Name] = value;
            }
            parsed = values;
        }, _stamp);
        if (parsed is not null) Volatile.Write(ref _overrides, parsed);
    }

    private static readonly HashSet<string> Elements = new(StringComparer.Ordinal)
    {
        "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne", "Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar", "K", "Ca",
        "Sc", "Ti", "V", "Cr", "Mn", "Fe", "Co", "Ni", "Cu", "Zn", "Ga", "Ge", "As", "Se", "Br", "Kr", "Rb", "Sr", "Y", "Zr",
        "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd", "In", "Sn", "Sb", "Te", "I", "Xe", "Cs", "Ba", "La", "Ce", "Pr", "Nd",
        "Pm", "Sm", "Eu", "Gd", "Tb", "Dy", "Ho", "Er", "Tm", "Yb", "Lu", "Hf", "Ta", "W", "Re", "Os", "Ir", "Pt", "Au", "Hg",
        "Tl", "Pb", "Bi", "Po", "At", "Rn", "Fr", "Ra", "Ac", "Th", "Pa", "U", "Np", "Pu", "Am", "Cm", "Bk", "Cf", "Es", "Fm",
        "Md", "No", "Lr", "Rf", "Db", "Sg", "Bh", "Hs", "Mt", "Ds", "Rg", "Cn", "Nh", "Fl", "Mc", "Lv", "Ts", "Og",
    };
}

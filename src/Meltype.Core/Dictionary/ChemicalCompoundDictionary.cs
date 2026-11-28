// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi

using System.Globalization;

namespace Meltype.Dictionary;

/// <summary>物質名の読みから化学式を出し、原子量から MW/FW を添える。</summary>
internal sealed class ChemicalCompoundDictionary
{
    private readonly Dictionary<string, List<Compound>> _compounds = new(StringComparer.Ordinal);
    private readonly AtomicWeights _weights;

    private ChemicalCompoundDictionary(AtomicWeights weights) => _weights = weights;

    public static ChemicalCompoundDictionary Load(AtomicWeights weights)
    {
        var dictionary = new ChemicalCompoundDictionary(weights);
        dictionary.AddText(Libraries.Lexicon.DictionarySource.ReadEmbedded("chemical-compounds.txt"));
        return dictionary;
    }

    private void AddText(string text)
    {
        foreach (var line in Libraries.Lexicon.DictionarySource.DataLines(text))
        {
            var parts = line.Split('\t');
            if (parts.Length != 3 || parts[0].Length == 0 || parts[1].Length == 0 || parts[2] is not ("MW" or "FW")) continue;
            if (!_compounds.TryGetValue(parts[0], out var compounds)) _compounds[parts[0]] = compounds = [];
            compounds.Add(new(parts[1], parts[2]));
        }
    }

    public IReadOnlyList<string> Lookup(string reading)
    {
        if (!_compounds.TryGetValue(reading, out var compounds)) return [];
        var candidates = new List<string>();
        foreach (var compound in compounds)
        {
            candidates.Add(compound.Formula);
            if (FormulaMass.TryCalculate(compound.Formula, _weights.Get, out var mass))
                candidates.Add($"{compound.Formula} ({compound.Kind}={mass.ToString("0.####", CultureInfo.InvariantCulture)})");
        }
        return candidates.Distinct(StringComparer.Ordinal).ToArray();
    }

    private sealed record Compound(string Formula, string Kind);
}

/// <summary>括弧・水和物を含む組成式を読み、各元素の質量を計算する。</summary>
internal static class FormulaMass
{
    public static bool TryCalculate(string formula, Func<string, decimal?> weightOf, out decimal mass)
    {
        var parser = new Parser(formula, weightOf);
        return parser.TryParse(out mass);
    }

    private sealed class Parser(string formula, Func<string, decimal?> weightOf)
    {
        private int _position;

        public bool TryParse(out decimal mass)
        {
            mass = 0;
            try
            {
                while (_position < formula.Length)
                {
                    var coefficient = ReadNumber() ?? 1;
                    var groupMass = ReadGroup(stopAtClose: false);
                    mass += coefficient * groupMass;
                    if (_position == formula.Length) return true;
                    if (formula[_position] is not ('·' or '.')) return false;
                    _position++;
                }
                return false;
            }
            catch (Exception ex) when (ex is FormatException or OverflowException)
            {
                mass = 0;
                return false;
            }
        }

        private decimal ReadGroup(bool stopAtClose)
        {
            decimal sum = 0;
            var hasElement = false;
            while (_position < formula.Length && formula[_position] != '·' && formula[_position] != '.')
            {
                if (formula[_position] == ')')
                {
                    if (!stopAtClose || !hasElement) throw new FormatException();
                    _position++;
                    return sum;
                }

                decimal itemMass;
                if (formula[_position] == '(')
                {
                    _position++;
                    itemMass = ReadGroup(stopAtClose: true);
                }
                else
                {
                    var symbol = ReadSymbol();
                    if (weightOf(symbol) is not { } weight) throw new FormatException();
                    itemMass = weight;
                    hasElement = true;
                }
                sum += itemMass * (ReadNumber() ?? 1);
                hasElement = true;
            }
            if (stopAtClose || !hasElement) throw new FormatException();
            return sum;
        }

        private string ReadSymbol()
        {
            if (_position >= formula.Length || formula[_position] is < 'A' or > 'Z') throw new FormatException();
            var start = _position++;
            if (_position < formula.Length && formula[_position] is >= 'a' and <= 'z') _position++;
            return formula[start.._position];
        }

        private int? ReadNumber()
        {
            var start = _position;
            var value = 0;
            while (_position < formula.Length && Digit(formula[_position]) is var digit && digit >= 0)
            {
                value = checked(value * 10 + digit);
                _position++;
            }
            return _position == start ? null : value > 0 ? value : throw new FormatException();
        }

        private static int Digit(char c) => c switch
        {
            >= '0' and <= '9' => c - '0',
            '₀' => 0,
            '₁' => 1,
            '₂' => 2,
            '₃' => 3,
            '₄' => 4,
            '₅' => 5,
            '₆' => 6,
            '₇' => 7,
            '₈' => 8,
            '₉' => 9,
            _ => -1,
        };
    }
}

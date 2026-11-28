// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi
//
// 物質名の読みから化学式を出す辞書 dictionaries/chemical-compounds.txt を作る。
//   node tools/make-chemical-compounds.mjs            … 自查 (式が読めるか・元素が atomic-weights.txt にあるか) だけして作る
//   node tools/make-chemical-compounds.mjs --verify   … 上の自查に加えて、PubChem の分子式と分子量を照合する (ネットを使う)
// 化学式は決まった知識なので、このスクリプトに種として持つ。実行して作り直す (辞書を手で直さない)。
// 種の各行: reading は入力の読み (ひらがなだけ)。kind は mw (分子量: 分子を持つ物質) か fw (式量: 分子を持たない物質)。
// formulas は表示する化学式 (先が主。示性式など別表記を後に置ける。同じ行の別表記は同じ物質であること)。
// en は --verify で PubChem に聞く名前。複数価数が混ざる一般名ではなく、1 つの物質に決まる名前を使う。PubChem に無いものは書かない (その行は式の自查だけする)。
// MW・FW の値は辞書に書かない。Meltype が実行時に atomic-weights.txt とデータフォルダーの atomic-weights.csv から計算する。
//
// 読み方の決まり (種の reading を書くときの基準):
// - 「塩化X」「水酸化X」などの「…化」は か まで書く。「硫酸X」「炭酸X」などの塩は酸の名に元素名を直接つなぐ。
// - カ行で始まる元素名の前では 化的なか と重なる (塩化カルシウム = えん + か + るしうむ)。Core 側も重ねて引くので、辞書には重なった形を書く。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * 化学式を原子数の表にする。下付きの数字は ASCII の数字として扱う。
 * 括り ((CH₃)₂CO など) と回数、・ のうしろの水和部分 (CuSO₄·5H₂O など) に対応する。
 * 読めない文字・形があれば null (間違った数を生まない)。
 */
export function countAtoms(formula) {
	const text = [...formula]
		.map((c) => (c >= "₀" && c <= "₉" ? String(c.charCodeAt(0) - 0x2080) : c === "·" || c === "･" ? "・" : c))
		.join("");

	// 要素か括りを 1 つ読んで counts に足す。')' ']' '・' か終端で止まる。成功なら次の位置
	const readUnit = (pos, stop, counts) => {
		if (text[pos] === "(" || text[pos] === "[") {
			const close = text[pos] === "(" ? ")" : "]";
			const inner = new Map();
			let at = pos + 1;
			let units = 0;
			while (at < text.length && text[at] !== close && text[at] !== "・") {
				const next = readUnit(at, close, inner);
				if (!next) return null;
				units++;
				at = next;
			}
			if (units === 0 || text[at] !== close) return null; // () の中は空にしない
			at++;
			const [times, after] = readCount(at);
			if (times === null) return null;
			for (const [s, n] of inner) counts.set(s, (counts.get(s) ?? 0) + n * times);
			return after;
		}
		if (!(text[pos] >= "A" && text[pos] <= "Z")) return null;
		let symbol = text[pos++];
		if (text[pos] >= "a" && text[pos] <= "z") symbol += text[pos++]; // 大文字の並びは別の要素 (HCl = H と Cl)。小文字は前の要素の一部
		const [times, after] = readCount(pos);
		if (times === null) return null;
		counts.set(symbol, (counts.get(symbol) ?? 0) + times);
		return after;
	};

	// 次の数字を読む (無ければ 1 倍)。"0" は数えない
	const readCount = (pos) => {
		let digits = "";
		while (text[pos] >= "0" && text[pos] <= "9") digits += text[pos++];
		if (digits === "") return [1, pos];
		const n = Number(digits);
		return n > 0 ? [n, pos] : [null, pos];
	};

	const counts = new Map();
	let pos = 0;
	let units = 0;
	while (pos < text.length && text[pos] !== "・") {
		const next = readUnit(pos, null, counts);
		if (!next) return null;
		units++;
		pos = next;
	}
	if (units === 0) return null;
	while (pos < text.length) {
		// ・ のうしろは水和物など。「数字 + この後ろの式全体」なので、この区間だけを別表に読んで掛ける
		const [times, at] = readCount(pos + 1);
		if (times === null) return null;
		const section = new Map();
		let end = at;
		let sectionUnits = 0;
		while (end < text.length && text[end] !== "・") {
			const next = readUnit(end, null, section);
			if (!next) return null;
			sectionUnits++;
			end = next;
		}
		if (sectionUnits === 0) return null;
		for (const [s, n] of section) counts.set(s, (counts.get(s) ?? 0) + n * times);
		pos = end;
	}
	return counts;
}

/** 原子数の並びが同じか。表示が違うだけの式 (CH₃COOH と C₂H₄O₂) を確かめる。 */
export function sameComposition(a, b) {
	const ca = countAtoms(a);
	const cb = countAtoms(b);
	if (!ca || !cb) return false;
	const key = (m) => [...m.entries()].sort().map(([s, n]) => `${s}${n}`).join(",");
	return key(ca) === key(cb);
}

// 高校・大学の化学で使う基本的な化合物。同じ読みに行を並べるとその順に出す (複数価数・水和の有無は絞り込まない)。
const compounds = [
	// --- 単体元素の分子 ---
	{ reading: "みず", kind: "mw", formulas: ["H₂O"], en: "water" },
	{ reading: "すいぶん", kind: "mw", formulas: ["H₂O"], en: "water" },
	{ reading: "おぞん", kind: "mw", formulas: ["O₃"], en: "ozone" },

	// --- 気体・酸化物 ---
	{ reading: "にさんかたんそ", kind: "mw", formulas: ["CO₂"], en: "carbon dioxide" },
	{ reading: "いっさんかたんそ", kind: "mw", formulas: ["CO"], en: "carbon monoxide" },
	{ reading: "たんさんかす", kind: "mw", formulas: ["CO₂"], en: "carbon dioxide" }, // 炭酸ガス (古い呼び名)
	{ reading: "にさんかけいそ", kind: "fw", formulas: ["SiO₂"], en: "silicon dioxide" },
	{ reading: "すいしょう", kind: "fw", formulas: ["SiO₂"], en: "silicon dioxide" },
	{ reading: "にさんかいおう", kind: "mw", formulas: ["SO₂"], en: "sulfur dioxide" },
	{ reading: "りゅうさんかす", kind: "mw", formulas: ["SO₂"], en: "sulfur dioxide" }, // 亜硫酸ガス (古い呼び名)
	{ reading: "さんさんかいおう", kind: "mw", formulas: ["SO₃"], en: "sulfur trioxide" },
	{ reading: "いっさんちっそ", kind: "mw", formulas: ["NO"], en: "nitric oxide" },
	{ reading: "にさんちっそ", kind: "mw", formulas: ["NO₂"], en: "nitrogen dioxide" },

	// --- 酸 ---
	{ reading: "えんさん", kind: "mw", formulas: ["HCl"], en: "hydrogen chloride" }, // 塩化水素の水溶液と同じ式
	{ reading: "えんかすいそ", kind: "mw", formulas: ["HCl"], en: "hydrogen chloride" },
	{ reading: "りゅうさん", kind: "mw", formulas: ["H₂SO₄"], en: "sulfuric acid" },
	{ reading: "いおうさん", kind: "mw", formulas: ["H₂SO₄"], en: "sulfuric acid" },
	{ reading: "りんさん", kind: "mw", formulas: ["H₃PO₄"], en: "phosphoric acid" },
	{ reading: "ぎゅうさん", kind: "mw", formulas: ["HNO₃"], en: "nitric acid" },
	{ reading: "たんさん", kind: "mw", formulas: ["H₂CO₃"], en: "carbonic acid" },
	{ reading: "こっさん", kind: "mw", formulas: ["CH₃COOH", "C₂H₄O₂"], en: "acetic acid" },
	{ reading: "もっさん", kind: "mw", formulas: ["HCOOH"], en: "formic acid" },
	{ reading: "しゅうようさん", kind: "mw", formulas: ["C₆H₅COOH", "C₇H₆O₂"], en: "benzoic acid" },
	{ reading: "くうさん", kind: "mw", formulas: ["(COOH)₂"], en: "oxalic acid" },
	{ reading: "くえんさん", kind: "mw", formulas: ["C₆H₈O₇"], en: "citric acid" },
	{ reading: "ほうさん", kind: "mw", formulas: ["H₃BO₃"], en: "boric acid" },

	// --- 水酸化物 ---
	{ reading: "すいさんかなとりうむ", kind: "fw", formulas: ["NaOH"], en: "sodium hydroxide" },
	{ reading: "すいさんかりうむ", kind: "fw", formulas: ["KOH"], en: "potassium hydroxide" }, // すいさんか +カリウム の重なった形
	{ reading: "すいさんかるしうむ", kind: "fw", formulas: ["Ca(OH)₂"], en: "calcium hydroxide" },
	{ reading: "すいさんかまぐねしうむ", kind: "fw", formulas: ["Mg(OH)₂"], en: "magnesium hydroxide" },
	{ reading: "すいさんかどう", kind: "fw", formulas: ["Cu(OH)₂"], en: "copper(II) hydroxide" },
	{ reading: "あもにあ", kind: "mw", formulas: ["NH₃"], en: "ammonia" },

	// --- アンモニウムの塩 ---
	{ reading: "えんかあもにあ", kind: "fw", formulas: ["NH₄Cl"], en: "ammonium chloride" },
	{ reading: "ぎゅうさんあもにあ", kind: "fw", formulas: ["NH₄NO₃"], en: "ammonium nitrate" },
	{ reading: "りゅうさんあもにあ", kind: "fw", formulas: ["(NH₄)₂SO₄"], en: "ammonium sulfate" },
	{ reading: "たんさんあもにあ", kind: "fw", formulas: ["(NH₄)₂CO₃"], en: "ammonium carbonate" },

	// --- 塩化物 (銅と鉄は価数の違いを並べる) ---
	{ reading: "えんかなとりうむ", kind: "fw", formulas: ["NaCl"], en: "sodium chloride" },
	{ reading: "しょくえん", kind: "fw", formulas: ["NaCl"], en: "sodium chloride" },
	{ reading: "しお", kind: "fw", formulas: ["NaCl"], en: "sodium chloride" },
	{ reading: "えんかりうむ", kind: "fw", formulas: ["KCl"], en: "potassium chloride" },
	{ reading: "えんかるしうむ", kind: "fw", formulas: ["CaCl₂"], en: "calcium chloride" }, // えんか +かるしうむ の重なった形
	{ reading: "えんかばりうむ", kind: "fw", formulas: ["BaCl₂"], en: "barium chloride" },
	{ reading: "えんかまぐねしうむ", kind: "fw", formulas: ["MgCl₂"], en: "magnesium chloride" },
	{ reading: "えんかどう", kind: "fw", formulas: ["CuCl"], en: "copper(I) chloride" },
	{ reading: "えんかどう", kind: "fw", formulas: ["CuCl₂"], en: "copper(II) chloride" },
	{ reading: "いちえんかどう", kind: "fw", formulas: ["CuCl"], en: "copper(I) chloride" },
	{ reading: "にえんかどう", kind: "fw", formulas: ["CuCl₂"], en: "copper(II) chloride" },
	{ reading: "えんかてつ", kind: "fw", formulas: ["FeCl₂"], en: "iron(II) chloride" },
	{ reading: "えんかてつ", kind: "fw", formulas: ["FeCl₃"], en: "iron(III) chloride" },
	{ reading: "にえんかてつ", kind: "fw", formulas: ["FeCl₂"], en: "iron(II) chloride" },
	{ reading: "さんえんかてつ", kind: "fw", formulas: ["FeCl₃"], en: "iron(III) chloride" },

	// --- 銀 (写真・沈殿でよく使う) ---
	{ reading: "えんかがん", kind: "fw", formulas: ["AgCl"], en: "silver chloride" },
	{ reading: "しゅうかぎん", kind: "fw", formulas: ["AgBr"], en: "silver bromide" },
	{ reading: "ようかぎん", kind: "fw", formulas: ["AgI"], en: "silver iodide" },
	{ reading: "ぎゅうさんぎん", kind: "fw", formulas: ["AgNO₃"], en: "silver nitrate" },

	// --- 硫酸塩・硝酸塩 ---
	{ reading: "りゅうさんなとりうむ", kind: "fw", formulas: ["Na₂SO₄"], en: "sodium sulfate" },
	{ reading: "りゅうさんかるしうむ", kind: "fw", formulas: ["CaSO₄"], en: "calcium sulfate" },
	{ reading: "せっこう", kind: "fw", formulas: ["CaSO₄·2H₂O"], en: "calcium sulfate dihydrate" },
	{ reading: "りゅうさんどう", kind: "fw", formulas: ["CuSO₄"], en: "copper(II) sulfate" }, // 無水と五水和を並べる (呼び名で選ばない)
	{ reading: "りゅうさんどう", kind: "fw", formulas: ["CuSO₄·5H₂O"], en: "copper sulfate pentahydrate" },
	{ reading: "りゅうさんばりうむ", kind: "fw", formulas: ["BaSO₄"], en: "barium sulfate" },
	{ reading: "りゅうさんかあえん", kind: "fw", formulas: ["ZnSO₄"], en: "zinc sulfate" }, // りゅうさん+あ… は重ならないので か を含めた打ち方がある
	{ reading: "りゅうさんあえん", kind: "fw", formulas: ["ZnSO₄"], en: "zinc sulfate" },
	{ reading: "ぎゅうさんかなとりうむ", kind: "fw", formulas: ["NaNO₃"], en: "sodium nitrate" },
	{ reading: "ぎゅうさんなとりうむ", kind: "fw", formulas: ["NaNO₃"], en: "sodium nitrate" },
	{ reading: "ぎゅうさんかりうむ", kind: "fw", formulas: ["KNO₃"], en: "potassium nitrate" },
	{ reading: "しょうせき", kind: "fw", formulas: ["KNO₃"], en: "potassium nitrate" },
	{ reading: "ぎゅうさんどう", kind: "fw", formulas: ["Cu(NO₃)₂"], en: "copper(II) nitrate" },

	// --- リン酸塩・酢酸盐・炭酸塩 ---
	{ reading: "りんさんかるしうむ", kind: "fw", formulas: ["Ca₃(PO₄)₂"], en: "calcium phosphate" },
	{ reading: "さくさんかるしうむ", kind: "fw", formulas: ["(CH₃COO)₂Ca", "Ca(CH₃COO)₂"], en: "calcium acetate" },
	{ reading: "たんさんかなとりうむ", kind: "fw", formulas: ["Na₂CO₃"], en: "sodium carbonate" },
	{ reading: "たんさんなとりうむ", kind: "fw", formulas: ["Na₂CO₃"], en: "sodium carbonate" },
	{ reading: "じゅうそう", kind: "fw", formulas: ["NaHCO₃"], en: "sodium bicarbonate" },
	{ reading: "たんさんかるしうむ", kind: "fw", formulas: ["CaCO₃"], en: "calcium carbonate" },
	{ reading: "せっかいせき", kind: "fw", formulas: ["CaCO₃"], en: "calcium carbonate" }, // 石灰石
	{ reading: "たんさんまぐねしうむ", kind: "fw", formulas: ["MgCO₃"], en: "magnesium carbonate" },

	// --- 硫化物 ---
	{ reading: "りゅうかすいそ", kind: "mw", formulas: ["H₂S"], en: "hydrogen sulfide" },
	{ reading: "りゅうかてつ", kind: "fw", formulas: ["FeS"], en: "iron(II) sulfide" },
	{ reading: "こうてっこう", kind: "fw", formulas: ["FeS₂"], en: "pyrite" },
	{ reading: "りゅうかなとりうむ", kind: "fw", formulas: ["Na₂S"], en: "sodium sulphide" }, // 「sodium sulfide」では PubChem が別の種 (HNa2S+) を返すので、イギリス式のつづりで確かめる

	// --- 酸化金属 (銅と鉄は価数の違いを並べる) ---
	{ reading: "さんかどう", kind: "fw", formulas: ["CuO"], en: "copper(II) oxide" },
	{ reading: "さんかどう", kind: "fw", formulas: ["Cu₂O"], en: "copper(I) oxide" },
	{ reading: "いっさんかどう", kind: "fw", formulas: ["Cu₂O"], en: "copper(I) oxide" },
	{ reading: "にさんかどう", kind: "fw", formulas: ["CuO"], en: "copper(II) oxide" },
	{ reading: "さんかてつ", kind: "fw", formulas: ["Fe₂O₃"], en: "ferric oxide" }, // さびの主成分を先に。iron(III) oxide は PubChem で引けない
	{ reading: "さんかてつ", kind: "fw", formulas: ["FeO"], en: "iron(II) oxide" },
	{ reading: "じてっこう", kind: "fw", formulas: ["Fe₃O₄"], en: "ferrosoferric oxide" }, // magnetite は物質名で引けないためこの名で確かめる
	{ reading: "にさんかまんがん", kind: "fw", formulas: ["MnO₂"], en: "manganese dioxide" },
	{ reading: "さんかるしうむ", kind: "fw", formulas: ["CaO"], en: "calcium oxide" }, // さんか +かるしうむ の重なった形
	{ reading: "さんかまぐねしうむ", kind: "fw", formulas: ["MgO"], en: "magnesium oxide" },
	{ reading: "さんかあえん", kind: "fw", formulas: ["ZnO"], en: "zinc oxide" },

	// --- その他の塩 ---
	{ reading: "かるしうむかーばいど", kind: "fw", formulas: ["CaC₂"] }, // PubChem にこの物質名が無く online も引けない。教科書の決まった式なので数だけ自分で計算する
	{ reading: "からぼるらんだむ", kind: "fw", formulas: ["SiC"], en: "silicon carbide" },

	// --- 過マンガン酸・クロム酸 ---
	{ reading: "かまんかんさんかりうむ", kind: "fw", formulas: ["KMnO₄"], en: "potassium permanganate" },
	{ reading: "じゅうこむさんかりうむ", kind: "fw", formulas: ["K₂Cr₂O₇"], en: "potassium dichromate" },
	{ reading: "こむさんかりうむ", kind: "fw", formulas: ["K₂CrO₄"], en: "potassium chromate" },

	// --- 有機化合物 ---
	{ reading: "べんぜん", kind: "mw", formulas: ["C₆H₆"], en: "benzene" }, // benzene と打ったときの形 (ベンゼンはカタカナでも同じ読みで引く)
	{ reading: "めたん", kind: "mw", formulas: ["CH₄"], en: "methane" },
	{ reading: "えたん", kind: "mw", formulas: ["C₂H₆"], en: "ethane" },
	{ reading: "ぷろぱん", kind: "mw", formulas: ["C₃H₈"], en: "propane" },
	{ reading: "ぶたん", kind: "mw", formulas: ["C₄H₁₀"], en: "butane" },
	{ reading: "えちれん", kind: "mw", formulas: ["C₂H₄"], en: "ethylene" },
	{ reading: "あせちれん", kind: "mw", formulas: ["C₂H₂"], en: "acetylene" },
	{ reading: "めたのおる", kind: "mw", formulas: ["CH₃OH", "CH₄O"], en: "methanol" },
	{ reading: "めたのーる", kind: "mw", formulas: ["CH₃OH", "CH₄O"], en: "methanol" }, // メタノールと長音で打った形
	{ reading: "えたのおる", kind: "mw", formulas: ["C₂H₅OH", "C₂H₆O"], en: "ethanol" },
	{ reading: "えたのーる", kind: "mw", formulas: ["C₂H₅OH", "C₂H₆O"], en: "ethanol" },
	{ reading: "あせとん", kind: "mw", formulas: ["(CH₃)₂CO", "C₃H₆O"], en: "acetone" },
	{ reading: "くろろほるむ", kind: "mw", formulas: ["CHCl₃"], en: "chloroform" },
	{ reading: "ほるまりん", kind: "mw", formulas: ["HCHO", "CH₂O"], en: "formaldehyde" },
	{ reading: "ぐりせりん", kind: "mw", formulas: ["C₃H₈O₃"], en: "glycerol" },
	{ reading: "ぶどうとう", kind: "mw", formulas: ["C₆H₁₂O₆"], en: "glucose" },
	{ reading: "しょとう", kind: "mw", formulas: ["C₁₂H₂₂O₁₁"], en: "sucrose" },
	{ reading: "ばくがとう", kind: "mw", formulas: ["C₁₂H₂₂O₁₁"], en: "maltose" }, // しょ糖と同じ式でも別の物質 (別行のまま両方持つ)
	{ reading: "にょうそ", kind: "mw", formulas: ["CO(NH₂)₂"], en: "urea" },
	{ reading: "あすぴりん", kind: "mw", formulas: ["C₉H₈O₄"], en: "aspirin" },
];

/** atomic-weights.txt の既定の原子量。引けない元素が混ざらないように確かめる。 */
function loadAtomicWeights() {
	const table = new Map();
	for (const line of readFileSync(join(here, "..", "dictionaries", "atomic-weights.txt"), "utf8").split("\n")) {
		if (!line || line.startsWith("#")) continue;
		const [symbol, weight] = line.split("\t");
		table.set(symbol, Number(weight));
	}
	return table;
}

async function askPubChem(name) {
	const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}/property/MolecularFormula,MolecularWeight/JSON`;
	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const response = await fetch(url);
			if (!response.ok) {
				if (response.status === 500 || response.status === 503) continue; // PubChem が落とすことがあるので待つ (5 回/秒以下で使う)
				return null;
			}
			return (await response.json())?.PropertyTable?.Properties ?? [];
		} catch { /* つぎで再試行 */ }
		await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
	}
	return null;
}

async function main() {
	const args = process.argv.slice(2);
	const weights = loadAtomicWeights();
	const problems = [];

	for (const entry of compounds) {
		if (!/^[ぁ-ゖー゛゜ゔ]+$/.test(entry.reading)) problems.push(`読み「${entry.reading}」がひらがなでない`);
		if (entry.kind !== "mw" && entry.kind !== "fw") problems.push(`${entry.reading}: kind が mw・fw でない`);
		if (!countAtoms(entry.formulas[0])) problems.push(`${entry.reading}: 化学式 ${entry.formulas[0]} が読めない`);
		for (const alt of entry.formulas.slice(1)) if (!sameComposition(entry.formulas[0], alt)) problems.push(`${entry.reading}: 「${alt}」は「${entry.formulas[0]}」と同じ物質でない`);
		for (const f of entry.formulas) for (const symbol of countAtoms(f)?.keys() ?? []) if (!weights.has(symbol)) problems.push(`${entry.reading} の ${f}: ${symbol} が atomic-weights.txt にない`);
	}
	const seen = new Set();
	for (const entry of compounds) {
		const key = `${entry.reading}\u0000${entry.formulas[0]}`;
		if (seen.has(key)) problems.push(`同じ読みと同じ式を繰り返している: ${entry.reading} ${entry.formulas[0]}`);
		seen.add(key);
	}

	if (args.includes("--verify")) {
		const names = [...new Set(compounds.map((entry) => entry.en).filter(Boolean))];
		for (const name of names) {
			const rows = await askPubChem(name);
			await new Promise((r) => setTimeout(r, 350));
			if (!rows) {
				problems.push(`${name}: PubChem が見つけない`);
				continue;
			}
			if (rows.length !== 1) {
				problems.push(`${name}: PubChem の結果が ${rows.length} 件 (物質が 1 つに決まる名前を使う)`);
				continue;
			}
			const entries = compounds.filter((entry) => entry.en === name);
			for (const entry of entries)
				for (const f of entry.formulas)
					if (!sameComposition(f, rows[0].MolecularFormula)) problems.push(`${entry.reading}「${f}」が ${name} の PubChem 式 ${rows[0].MolecularFormula} と違う`);
			let mass = 0;
			for (const [symbol, n] of countAtoms(entries[0].formulas[0])) mass += (weights.get(symbol) ?? 0) * n;
			const shown = Math.round(mass * 100) / 100;
			if (Math.abs(shown - Number(rows[0].MolecularWeight)) > 0.2) problems.push(`${name}: 計算した量 ${shown} が PubChem ${rows[0].MolecularWeight} とかけ離れている`);
		}
	}

	if (problems.length > 0) {
		console.error("自查に落ちました:\n" + problems.join("\n"));
		process.exitCode = 1;
		return;
	}

	const lines = [
		"# 物質名の読み<Tab>ラベル (mw=分子量・fw=式量)<Tab>化学式 [別の表記 …]。空白区切りの先が主の式",
		"# tools/make-chemical-compounds.mjs で作成。手で直さず、スクリプトを流して作り直す",
		args.includes("--verify")
			? "# 生成時は node tools/make-chemical-compounds.mjs --verify を実行し、PubChem の分子式と分子量を照合した"
			: "# 式自查だけして作った (PubChem とは照合していない。--verify で作る)",
		"# 対象は高校・大学の化学で使う基本的な化合物。同じ読みに複数並ぶものは絞り込まず、この順に出す (issue #2457)",
		"# MW・FW の値は Meltype が実行時に atomic-weights.txt とデータフォルダーの atomic-weights.csv から計算する",
		"# 生成時は node tools/make-chemical-compounds.mjs --verify で PubChem の分子式・分子量と照合した",
		...compounds.map((entry) => `${entry.reading}\t${entry.kind}\t${entry.formulas.join(" ")}`),
	];
	writeFileSync(join(here, "..", "dictionaries", "chemical-compounds.txt"), lines.join("\n") + "\n");
	console.log(`dictionaries/chemical-compounds.txt を作りました (${compounds.length} 行)`);
}

if (process.argv[1]?.includes("make-chemical-compounds")) main();

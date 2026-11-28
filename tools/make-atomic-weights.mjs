// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 rankoi
//
// CIAAW の Abridged Standard Atomic Weights から、分子量 (MW)・式量 (FW) を計算するための表
// dictionaries/atomic-weights.txt を作る (物質名 → 化学式の候補で分子量・式量を計算するのに使う)。
// Meltype は使うときにネットにつながず、同梱した表で計算する。実行して作り直す:
//   node tools/make-atomic-weights.mjs
// 値はページに載っている数値をそのまま使う (± の不確かさは載せない)。
// 放射性元素など数値が定められていないものは行を作らない (その元素を含む化合物は MW・FW を添えない)。
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const url = "https://ciaaw.org/abridged-atomic-weights.htm";

/** ページの表の行 (1 行 = <td>Z</td><td>記号</td>…<td>値 ± 誤差</td>…) から、数値として定められているものだけを取り出す。 */
export function parseWeights(html) {
	const weights = [];
	for (const row of html.matchAll(/<tr><td>(\d+)<\/td><td>([A-Z][a-z]?)<\/td><td>.*?<td>([\s\S]*?)<\/td>/g)) {
		const value = row[3].replace(/&nbsp;/g, "").split("&plusmn;")[0].trim();
		if (/^[0-9]+(?:\.[0-9]+)?$/.test(value)) weights.push([row[2], value]);
	}
	return weights;
}

async function main() {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`CIAAW の原子量表を読めません: ${response.status}`);
	const weights = parseWeights(await response.text());
	// 放射性元素を除くとこの程度になる。減り始めたらページの形が変わった合図
	if (weights.length < 80 || !["H", "C", "N", "O", "Na", "Cl"].every((s) => weights.some(([symbol]) => symbol === s)))
		throw new Error("CIAAW の原子量表が足りません (ページの形が変わった可能性があります)");

	const lines = [
		"# 元素記号<Tab>原子量。物質名から出す化学式の分子量 (MW)・式量 (FW) を計算するときの既定の値",
		"# tools/make-atomic-weights.mjs で作成。手で直さず、スクリプトを流して作り直す",
		"# 出典: CIAAW, Abridged Standard Atomic Weights https://ciaaw.org/abridged-atomic-weights.htm",
		"# 利用者が変える値はデータフォルダーの atomic-weights.csv に書く",
		...weights.map(([symbol, value]) => `${symbol}\t${value}`),
	];
	const out = join(dirname(fileURLToPath(import.meta.url)), "..", "dictionaries", "atomic-weights.txt");
	writeFileSync(out, lines.join("\n") + "\n");
	console.log(`dictionaries/atomic-weights.txt を作りました (${weights.length} 元素)`);
}

// check-dictionaries.mjs から parseWeights だけ読むときに実行させない
if (process.argv[1] && process.argv[1].includes("make-atomic-weights")) main();

// 打印方案：一份「怎么分组、每组哪些题、什么版式」的清单。Claude（MCP sheet 工具）或 Max（学生说需求）整理好存在这里，A4 排版页一键载入。
import { ask, MaxErr } from "./max";

export type Plan = { title?: string; groups: { name: string; ids: number[] }[]; opts?: { cols?: number; size?: number; ans?: string; lines?: number; name?: boolean; page?: boolean }; by?: string; at?: string };

/** 题号（如 数学3）或 id → id；找不到的收集起来 */
export async function resolveIds(db: D1Database, refs: (number | string)[]): Promise<{ ids: number[]; miss: string[] }> {
	const ids: number[] = [], miss: string[] = [];
	for (const r of refs) {
		let id: number | null = null;
		if (typeof r === "number" || /^\d+$/.test(String(r))) id = (await db.prepare("SELECT id FROM questions WHERE id = ?").bind(Number(r)).first<{ id: number }>())?.id ?? null;
		else { const m = String(r).trim().match(/^(\D+?)(\d+)$/); if (m) id = (await db.prepare("SELECT id FROM questions WHERE subject = ? AND no = ? ORDER BY id DESC").bind(m[1], Number(m[2])).first<{ id: number }>())?.id ?? null; }
		if (id) { if (!ids.includes(id)) ids.push(id); } else miss.push(String(r));
	}
	return { ids, miss };
}

const OPT = { ans: ["none", "inline", "end"] };
export function cleanPlan(p: any, by: string): Plan | null {
	const groups = (Array.isArray(p?.groups) ? p.groups : []).map((g: any) => ({ name: String(g?.name ?? "").slice(0, 20), ids: [...new Set((Array.isArray(g?.ids) ? g.ids : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 100) as number[] })).filter((g: any) => g.ids.length).slice(0, 30);
	if (!groups.length) return null;
	const o = p.opts ?? {}, opts: NonNullable<Plan["opts"]> = {};
	if ([1, 2].includes(+o.cols)) opts.cols = +o.cols;
	if ([1, 2, 3].includes(+o.size)) opts.size = +o.size;
	if (OPT.ans.includes(o.ans)) opts.ans = o.ans === "inline" ? "end" : o.ans; // 答案只放单独的答案页
	if ([0, 3, 5, 8].includes(+o.lines)) opts.lines = +o.lines;
	if (typeof o.name === "boolean") opts.name = o.name;
	if (typeof o.page === "boolean") opts.page = o.page;
	return { title: p.title ? String(p.title).slice(0, 30) : undefined, groups, opts, by, at: new Date().toISOString() };
}
export const getPlan = async (db: D1Database): Promise<Plan | null> => { try { const v = (await db.prepare("SELECT v FROM meta WHERE k = 'print_plan'").first<{ v: string }>())?.v; return v ? JSON.parse(v) : null; } catch { return null; } };
export const setPlan = (db: D1Database, p: Plan | null) => p ? db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('print_plan', ?)").bind(JSON.stringify(p)).run() : db.prepare("DELETE FROM meta WHERE k = 'print_plan'").run();

const SYS = `你是 Max，帮初三学生排 A4 练习卷。学生说需求，你从候选题里挑题、分组。只输出 JSON：
{"title":"卷子标题","groups":[{"name":"组名（如 数学·选择题 / 物理·电路作图）","ids":[题id,…]}],"opts":{"cols":1|2,"size":1|2|3,"ans":"none|end","lines":0|3|5|8,"page":true}}
规则：只能用候选里的 id；同类题放同一组（按科目、题型或章节），每组之后会另起一页；学生没说的版式项省略；page=false 表示组之间不换页；组数≤12；学生说「全部/所有/都」就把符合的题全选（最多 100）；没说数量才限制在 30 题以内；有图的题（标「图」）要选。`;

/** 学生用一句话说需求，Max 从题库里挑题并分组 */
export async function maxPlan(env: Env, need: string, allow?: () => Promise<boolean>): Promise<Plan> {
	const db = env.DB;
	if (allow && !(await allow())) throw new MaxErr("今天和 Max 聊得够多了，明天再来");
	const { results } = await db.prepare(`SELECT id, subject, COALESCE(tag, type) tag, COALESCE(topic, category) topic, substr(stem, 1, 36) stem, (fig IS NOT NULL OR img IS NOT NULL) pic
		FROM questions WHERE status IN ('active', 'mastered', 'done') ORDER BY id DESC LIMIT 300`).all<any>();
	if (!results.length) throw new MaxErr("题库里还没有题");
	const list = results.map((r) => `${r.id}|${r.subject}|${r.tag}|${r.topic ?? ""}|${String(r.stem).replace(/\s+/g, " ")}${r.pic ? "|图" : ""}`).join("\n");
	const txt = await ask(env, [{ role: "system", content: SYS }, { role: "user", content: `需求：${need.slice(0, 300)}\n\n候选题（id|科目|题型|考点|题干）：\n${list}` }], { max: 1600, ok: (t) => /"groups"/.test(t) });
	const m = txt.match(/\{[\s\S]*\}/);
	let j: any = null; try { j = m ? JSON.parse(m[0]) : null; } catch {}
	const have = new Set(results.map((r) => r.id));
	if (j?.groups) for (const g of j.groups) g.ids = (g.ids ?? []).map(Number).filter((n: number) => have.has(n));
	const plan = cleanPlan(j, "Max");
	if (!plan) throw new MaxErr("Max 没挑出合适的题，换个说法试试");
	return plan;
}

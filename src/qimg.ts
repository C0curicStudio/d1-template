// 题目配图：Claude 推题/批量补图时给 data:URI、纯 base64 或 https 图片网址，存进 photos 表（原图不压缩，打印才清楚），题上只记 key。
const MAX_BYTES = 1_400_000; // D1 单行上限约 2MB，base64 后会变大
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

function sniff(b: Uint8Array): string | null {
	if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
	if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
	if (b[0] === 0x47 && b[1] === 0x49) return "image/gif";
	if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return "image/webp";
	return null;
}
const b64 = (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

/** 一张图 → photos.key；失败抛错（带原因，回给 Claude） */
async function one(db: D1Database, s: string): Promise<string> {
	s = s.trim();
	if (/^qimg\/[\w.-]+$/.test(s)) { // 已有的 key：保留
		if (await db.prepare("SELECT 1 FROM photos WHERE key = ?").bind(s).first()) return s;
		throw new Error(`图 ${s} 不存在`);
	}
	let bytes: Uint8Array;
	if (/^https:\/\//i.test(s)) {
		const r = await fetch(s, { headers: { accept: "image/*" } });
		if (!r.ok) throw new Error(`图片网址打不开（${r.status}）`);
		bytes = new Uint8Array(await r.arrayBuffer());
	} else {
		const raw = s.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
		if (raw.length > MAX_BYTES * 1.4) throw new Error("图片太大（需小于 1.4MB）");
		try { const bin = atob(raw); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); } catch { throw new Error("图片不是合法的 base64"); }
	}
	if (bytes.length > MAX_BYTES) throw new Error("图片太大（需小于 1.4MB）：先压一下再推");
	const type = sniff(bytes);
	if (!type) throw new Error("只支持 png/jpg/webp/gif 图片");
	const key = `qimg/${crypto.randomUUID()}.${EXT[type]}`;
	await db.prepare("INSERT INTO photos (key, content_type, data) VALUES (?, ?, ?)").bind(key, type, b64(bytes)).run();
	return key;
}

/** 配图输入 → 存好后的 JSON 字符串；null/空数组 = 清除（返回 null）；undefined 不动（由调用方判断） */
export async function saveImgs(db: D1Database, x: unknown): Promise<string | null> {
	const list = (Array.isArray(x) ? x : x ? [x] : []).filter((v): v is string => typeof v === "string" && !!v.trim()).slice(0, 4);
	const keys: string[] = [];
	for (const s of list) keys.push(await one(db, s));
	return keys.length ? JSON.stringify(keys) : null;
}
export const imgUrls = (raw?: string | null): string[] => { try { const a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a.map((k: string) => "/photo/" + k) : []; } catch { return []; } };

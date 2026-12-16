// A4 排版：选题 → 版式 → 自动分页成真正的 A4 页面 → 打印 / 存 PDF（iOS App 里走系统 AirPrint 或蓝牙打印机）
(() => {
	const MM = 96 / 25.4, W = 210, H = 297, PAD = 12, GAP = 8;
	const native = window.webkit?.messageHandlers?.maxnote; // iOS App 的桥；浏览器里没有
	const opt = { cols: 1, size: 2, ans: "end", lines: 4, name: true, grp: "stype", page: "subj", pic: 1 };
	let plan = null, planOf = new Map(); // Claude / Max 排好的方案：题 id → 组名
	const sel = new Set((new URLSearchParams(location.search).get("ids") || "").split(",").map(Number).filter(Boolean));
	let src = "bank", subject = "", list = [], seq = 0, timer = 0;
	const SRC = [["bank", "题库"], ["wrong", "错题本"], ["mastered", "错题文件夹"], ["all", "全集"]];
	const segs = {};
	const seg = (id, key, items) => {
		const box = $("#" + id);
		const draw = () => box.replaceChildren(...items.map(([v, t]) => el("button", { type: "button", className: opt[key] === v ? "on" : "", textContent: t, onclick: () => { opt[key] = v; draw(); schedule(); } })));
		draw();
		segs[key] = draw;
	};
	seg("o-grp", "grp", [["none", "不分"], ["stype", "科目+题型"], ["subject", "科目"], ["topic", "考点"], ["plan", "按方案"]]);
	seg("o-page", "page", [["subj", "换科目才换页"], [true, "每类另起一页"], [false, "连着排"]]);
	seg("o-pic", "pic", [[0, "小"], [1, "中"], [2, "大"]]);
	seg("o-cols", "cols", [[1, "单栏"], [2, "双栏"]]);
	seg("o-size", "size", [[1, "小"], [2, "中"], [3, "大"]]);
	seg("o-ans", "ans", [["none", "不带"], ["end", "末页答案"]]); // 答案和解析只放在单独的答案页，不跟在题下面
	seg("o-lines", "lines", [[0, "不留"], [3, "3 行"], [5, "5 行"], [8, "8 行"]]);
	$("#title").oninput = $("#o-name").onchange = () => { opt.name = $("#o-name").checked; schedule(); };

	// ---------- 选题 ----------
	function drawSrc() {
		$("#src").replaceChildren(...SRC.map(([k, n]) => el("button", { className: "tab" + (src === k ? " on" : ""), textContent: n, onclick: () => { src = k; subject = ""; loadList(); } })));
	}
	async function loadList() {
		drawSrc();
		const my = ++seq, url = src === "bank" ? "/api/bank" : src === "all" ? "/api/library?limit=100" : "/api/wrong?tab=" + (src === "mastered" ? "mastered" : "active");
		const d = await api(url).catch((e) => (toast(e.message), { items: [] }));
		if (my !== seq) return;
		list = d.items;
		drawList();
	}
	function drawList() {
		const subs = [...new Set(list.map((q) => q.subject))];
		if (subject && !subs.includes(subject)) subject = "";
		$("#chips").replaceChildren(...["", ...subs].map((s) => el("button", { className: "chip" + (s === subject ? " on" : ""), textContent: s || "全部", onclick: () => { subject = s; drawList(); } })));
		const shown = list.filter((q) => !subject || q.subject === subject), box = $("#pick");
		box.replaceChildren();
		if (!shown.length) box.append(el("p", { className: "mute", style: "padding:12px", textContent: "这里没有题" }));
		let last = "";
		for (const q of shown) {
			const g = q.subject + " › " + (q.topic || q.category || "未分类");
			if (g !== last) { last = g; box.append(el("div", { className: "pg", textContent: g })); }
			const cb = el("input", { type: "checkbox", checked: sel.has(q.id), onchange: () => { cb.checked ? sel.add(q.id) : sel.delete(q.id); count(); schedule(); } });
			box.append(el("label", {}, cb, el("span", { textContent: q.stem.replace(/^[^·]*·/, "").slice(0, 70) })));
		}
		count();
	}
	const count = () => ($("#cnt").textContent = `已选 ${sel.size} 题`);
	$("#all").onclick = () => { list.filter((q) => !subject || q.subject === subject).forEach((q) => sel.add(q.id)); drawList(); schedule(); };
	$("#none").onclick = () => { sel.clear(); drawList(); schedule(); };

	// ---------- 排版 ----------
	const schedule = () => { clearTimeout(timer); timer = setTimeout(render, 250); };
	const tagOf = (q) => q.tag || "";
	let colPx = 600;
	function qBlock(q, n) {
		const body = el("div", { className: "qb" });
		const meta = [q.subject, q.topic || q.category].filter(Boolean).join(" · ");
		body.append(el("div", { className: "qm", textContent: meta }), el("div", { className: "qs", textContent: q.stem }));
		if (q.fig && typeof Fig !== "undefined") { const f = Fig.print(q.fig, Math.min(colPx - 40, [40, 55, 75][opt.pic] * MM * 1.3), [32, 45, 62][opt.pic] * MM); if (f) body.append(f); } // 题图：高分辨率画布 / 矢量 SVG
		for (const u of q.imgs || []) body.append(el("img", { className: "qimg", src: u, alt: "题图", decoding: "sync", style: `max-height:${[40, 58, 80][opt.pic]}mm` })); // 配图：原图，不压缩
		if (q.options?.length) body.append(el("div", { className: "qo" + (q.options.every((o) => o.length < 16) ? " two" : "") }, ...q.options.map((o) => el("div", { textContent: o }))));
		const draw = /作图|函数|电路|光路|受力/.test(tagOf(q)), long = q.type === "short" && !draw;
		if (draw) body.append(el("div", { className: "box" }));
		else if (long && opt.lines) for (let i = 0; i < opt.lines; i++) body.append(el("div", { className: "ln" }));
		if (opt.ans === "inline") body.append(ansLine(q));
		return el("div", { className: "q" }, el("div", { className: "qn", textContent: n + "." }), body);
	}
	const ansLine = (q) => el("div", { className: "qa", textContent: "答案：" + (q.answer || []).join(" / ") + (q.explanation ? "　解析：" + q.explanation : "") });
	function aBlock(q, n) {
		return el("div", { className: "q" }, el("div", { className: "qn", textContent: n + "." }), el("div", { className: "qb" }, el("div", { className: "qs", textContent: (q.answer || []).join(" / ") || "（无）" }), q.explanation ? el("div", { className: "qm", style: "font-size:.85em;color:#444", textContent: "解析：" + q.explanation }) : ""));
	}
	function header() {
		const h = el("div", { className: "ph" }, el("h1", { textContent: $("#title").value || "练习" }), el("span", { textContent: opt.name ? "姓名：__________　日期：__________" : new Date().toLocaleDateString("zh-CN") }));
		return h;
	}
	async function render() {
		const my = ++seq, paper = $("#paper");
		const ids = [...sel];
		if (!ids.length) { paper.replaceChildren(el("p", { className: "mute noprint", style: "padding:20px", textContent: "先在上面选题，这里会出现排好版的 A4 页面。" })); return; }
		let items = [];
		for (let i = 0; i < ids.length; i += 50) items.push(...(await api("/api/print?ids=" + ids.slice(i, i + 50).join(","))).items);
		if (my !== seq) return;
		await ready();
		const cls = "s" + opt.size, colW = ((W - 2 * PAD) * MM - (opt.cols - 1) * GAP * MM) / opt.cols;
		colPx = colW;
		// 分类：每组一个标题，组内题号重新从 1 数；组间另起一页（或连着排）
		const gname = (q) => opt.grp === "plan" && plan ? planOf.get(q.id) || "其它" : opt.grp === "subject" ? q.subject : opt.grp === "topic" ? q.subject + " › " + (q.topic || q.category || "未分类") : opt.grp === "stype" || opt.grp === "plan" ? q.subject + " · " + (q.tag || ({ single: "选择", multi: "选择", fill: "填空", short: "解答" })[q.type] || "题") : "";
		const groups = [];
		for (const q of items) { const n = gname(q); let g = groups.find((x) => x.name === n); if (!g) groups.push((g = { name: n, items: [] })); g.items.push(q); }
		if (opt.grp !== "plan" || !plan) { const so = [...new Set(items.map((q) => q.subject))]; groups.sort((a, b) => so.indexOf(a.items[0].subject) - so.indexOf(b.items[0].subject)); } // 同一科的类排在一起
		if (opt.grp === "plan" && plan) groups.sort((a, b) => planIdx(a.name) - planIdx(b.name));
		const CN = "一二三四五六七八九十";
		const label = (g, i) => (g.name ? `${CN[i] || i + 1}、${g.name}` : "");
		const flow = []; // {kind:"gh"|"q"|"sec", el, brk:true=这里换页}
		const ansBlocks = [], hs = new Map();
		const meas = el("div", { id: "meas", className: "sheet " + cls, style: `width:${colW}px;height:auto;padding:0;overflow:visible` });
		document.body.append(meas);
		groups.forEach((g, gi) => {
			if (g.name) { const h = el("div", { className: "gh", textContent: label(g, gi) }, el("small", { textContent: `${g.items.length} 题` })); flow.push({ el: h, g: gi, brk: false }); }
			g.items.forEach((q, i) => flow.push({ el: qBlock(q, i + 1), g: gi, brk: false }));
		});
		if (opt.ans === "end") groups.forEach((g, gi) => { if (g.name) ansBlocks.push(el("div", { className: "gh", textContent: label(g, gi) })); g.items.forEach((q, i) => ansBlocks.push(aBlock(q, i + 1))); });
		flow.forEach((f) => meas.append(f.el));
		ansBlocks.forEach((b) => meas.append(b));
		math(meas);
		await Promise.all([...meas.querySelectorAll("img")].map((im) => (im.decode ? im.decode().catch(() => {}) : 0))); // 图片解码完再量高度
		await new Promise((r) => setTimeout(r, 120)); // 等公式排完再量高度
		const px = (b) => { const cs = getComputedStyle(b); return b.offsetHeight + parseFloat(cs.marginBottom || 0); };
		[...flow.map((f) => f.el), ...ansBlocks].forEach((b) => hs.set(b, px(b)));
		// 换页规则：默认只有「换科目」才另起一页（数学和物理分开，同一科的各题型挤在一起省纸）
		const subjOf = (g) => (new Set(g.items.map((q) => q.subject)).size === 1 ? g.items[0].subject : "");
		flow.forEach((f) => { if (f.el.className === "gh" && f.g > 0) f.brk = opt.page === true || (opt.page === "subj" && (subjOf(groups[f.g]) !== subjOf(groups[f.g - 1]) || !subjOf(groups[f.g]))); });
		const pages = [], hd = header();
		const full = (H - 2 * PAD) * MM - 22; // 每页可用高度（留页脚）
		const probe = el("div", { className: "sheet " + cls, style: "height:auto;position:absolute;left:-9999px;visibility:hidden" }, hd.cloneNode(true));
		document.body.append(probe);
		const headH = probe.firstChild.offsetHeight + 4 * MM; probe.remove();
		let page = null, col = 0, used = 0;
		const newPage = (first) => { page = { head: first, cols: Array.from({ length: opt.cols }, () => []), room: first ? full - headH : full }; pages.push(page); col = 0; used = 0; };
		const put = (b) => {
			const h = hs.get(b) ?? 0;
			if (used + h > page.room && used > 0) { if (++col >= opt.cols) newPage(false); used = 0; }
			page.cols[col].push(b); used += h;
		};
		newPage(true);
		for (const f of flow) { if (f.brk && (used > 0 || col > 0 || page.cols.some((c) => c.length))) newPage(false); put(f.el); }
		if (ansBlocks.length) { newPage(false); const sec = el("div", { className: "sec", textContent: "参考答案与解析" }); hs.set(sec, 36); put(sec); ansBlocks.forEach(put); }
		const sheets = pages.map((p, i) => {
			const s = el("div", { className: "sheet " + cls });
			if (p.head) s.append(hd.cloneNode(true));
			s.append(el("div", { className: "cols" }, ...p.cols.map((c) => el("div", { className: "col" }, ...c))), el("div", { className: "pf", textContent: `${i + 1} / ${pages.length}` }));
			return s;
		});
		meas.remove();
		paper.replaceChildren(...sheets);
		fit();
		$("#hint").textContent = `共 ${items.length} 题，${pages.length} 页 A4。` + (native ? "" : "打印时在设置里选「更多设置 → 背景图形」，纸张 A4、边距「无」，图和字最清楚。");
	}
	const ready = async () => { for (let i = 0; i < 40 && !(window.renderMathInElement && typeof Fig !== "undefined"); i++) await new Promise((r) => setTimeout(r, 100)); };
	// 手机屏幕比 A4 窄：整体缩放预览（打印时不缩放）
	function fit() {
		const p = $("#paper"), k = Math.min(1, (innerWidth - 0) / (W * MM));
		p.style.zoom = k < 1 ? String(k) : "";
	}
	addEventListener("resize", fit);

	// ---------- Claude / Max 整理的方案 ----------
	const planIdx = (n) => plan.groups.findIndex((g) => g.name === n) + (n === "其它" ? 999 : 0);
	function usePlan(p, from) {
		plan = p; planOf = new Map();
		sel.clear();
		for (const g of p.groups) for (const id of g.ids) { sel.add(id); planOf.set(id, g.name); }
		if (p.title) $("#title").value = p.title;
		const o = p.opts || {};
		for (const k of ["cols", "size", "ans", "lines"]) if (o[k] !== undefined) opt[k] = o[k];
		if (opt.ans === "inline") opt.ans = "end";
		if (o.name !== undefined) { opt.name = o.name; $("#o-name").checked = o.name; }
		opt.grp = "plan"; opt.page = o.page === undefined ? "subj" : o.page;
		["cols", "size", "ans", "lines", "grp", "page"].forEach((k) => segs[k]?.());
		$("#planmsg").textContent = `${from}排好了：${p.groups.length} 组、${sel.size} 题，下面预览。`;
		count(); drawList(); schedule();
	}
	$("#ask").onclick = async () => {
		const need = $("#need").value.trim();
		if (!need) return toast("先说说想怎么排");
		const b = $("#ask"); b.disabled = true; b.textContent = "Max 整理中…";
		try { usePlan((await api("/api/print/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ need }) })).plan, "Max "); }
		catch (e) { toast(e.message); }
		b.disabled = false; b.textContent = "整理";
	};
	api("/api/print/plan").then((d) => {
		const p = d.plan;
		if (!p) return;
		if (new URLSearchParams(location.search).get("plan")) return usePlan(p, (p.by || "Max") + " "); // 从 Max 聊天跳来：直接载入
		$("#planmsg").replaceChildren(el("button", { type: "button", className: "btn small", textContent: `载入 ${p.by || "Claude"} 排好的方案（${p.groups.length} 组 ${p.groups.reduce((t, g) => t + g.ids.length, 0)} 题）`, onclick: () => usePlan(p, (p.by || "Claude") + " ") }));
	}).catch(() => {});

	// ---------- 打印 ----------
	const acts = $("#acts");
	acts.append(el("button", { type: "button", className: "btn primary", textContent: native ? "打印（AirPrint）" : "打印 / 存为 PDF", onclick: () => {
		if (!sel.size) return toast("先选题");
		native ? native.postMessage({ type: "print" }) : window.print();
	} }));
	if (native) acts.append(el("button", { type: "button", className: "btn", textContent: "蓝牙打印机", onclick: () => {
		if (!sel.size) return toast("先选题");
		native.postMessage({ type: "bluetooth", sheets: document.querySelectorAll("#paper .sheet").length });
	} }));
	$("#hint").textContent = native ? "" : "提示：在 iPhone 上安装 MAX NOTE App 后，这里可以直接走 AirPrint 或蓝牙打印机。";

	drawSrc();
	loadList();
	if (sel.size) render(); else schedule();
})();

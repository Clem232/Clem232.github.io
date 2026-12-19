// Écran de chargement : une fleur à l'encre se dessine trait par trait, depuis la tige,
// puis l'aquarelle se pose sur les fleurs et les feuilles. La page se découvre quand elle est prête.
// Les dessins (assets/botanical/*.webp, fond transparent) sont relus ici : le trait est recalculé dans l'encre du site.
(() => {
	const root = document.documentElement;
	const veil = document.querySelector(".loader");
	if (!veil || !root.classList.contains("has-loader")) return;

	const FLOWERS = [
		{ src: "assets/botanical/botanical-flowers.webp" },
		{ src: "assets/botanical/calla-lilies.webp" },
		{ src: "assets/botanical/ink-dahlia.webp" },
		{ src: "assets/botanical/ink-flower-branch.webp" },
		{ src: "assets/botanical/leafy-willow.webp" },
		{ src: "assets/botanical/water-lilies.webp" },
		{ src: "assets/botanical/wild-daisies.webp", crop: 0.07 }
	];
	const PETALS = ["#e0778f", "#eea33a", "#8f7bd0", "#4e95d0", "#d8628c", "#f0c03c"];
	const LEAVES = ["#6da876", "#4f9f92", "#93ad58"];
	const LINE = 1.1; // secondes pour tout le trait
	const SETTLE = 0.35; // l’aquarelle finit de s’étaler
	const FRONT = 0.035;

	const random = Math.random;
	const clamp = (value) => (value < 0 ? 0 : value > 1 ? 1 : value);
	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const dark = root.classList.contains("dark-theme");

	// Une fleur différente à chaque page ; plus vive une fois qu'on l'a déjà vue.
	let pick = Math.floor(random() * FLOWERS.length);
	let pace = 1;
	try {
		const last = sessionStorage.getItem("portfolio-loader");
		if (last !== null) {
			pace = 1.45;
			if (Number(last) === pick) pick = (pick + 1 + Math.floor(random() * (FLOWERS.length - 1))) % FLOWERS.length;
		}
		sessionStorage.setItem("portfolio-loader", String(pick));
	} catch {}

	const art = document.createElement("div");
	art.className = "loader-art";
	const wash = document.createElement("canvas");
	wash.className = "loader-wash";
	const line = document.createElement("canvas");
	line.className = "loader-line";
	art.append(wash, line);
	veil.append(art);
	const washContext = wash.getContext("2d");
	const lineContext = line.getContext("2d");

	// La page est prête quand tout est chargé (et, sur l'accueil, quand le dépliant est imprimé).
	let ready = false;
	const waits = [new Promise((resolve) => {
		if (document.readyState === "complete") resolve();
		else window.addEventListener("load", resolve, { once: true });
	})];
	if (document.fonts) waits.push(document.fonts.ready);
	if (root.classList.contains("has-folio")) {
		waits.push(new Promise((resolve) => document.addEventListener("portfolio:folio-ready", resolve, { once: true })));
	}
	Promise.race([Promise.all(waits), wait(7000)]).then(() => { ready = true; });

	let drawing = null;
	let clock = 0;
	let last = performance.now();
	let started = performance.now();
	let hurry = false;
	let leaving = false;
	let stopped = false;
	let covering = false;

	const flower = FLOWERS[pick];
	const image = new Image();
	image.decoding = "async";
	image.src = flower.src;
	image.decode()
		.then(() => { drawing = prepare(image, flower.crop || 0.012); clock = 0; last = performance.now(); })
		.catch((error) => { console.warn("Écran de chargement :", error); drawing = null; });
	requestAnimationFrame(frame);

	["pointerdown", "keydown"].forEach((type) => veil.addEventListener(type, () => { hurry = true; }));
	window.addEventListener("keydown", () => { if (!stopped) hurry = true; });

	function percentile(histogram, total, fraction) {
		let count = 0;
		for (let value = 0; value < 256; value++) {
			count += histogram[value];
			if (count >= total * fraction) return value;
		}
		return 255;
	}

	function prepare(source, crop) {
		const sx = source.naturalWidth * crop;
		const sy = source.naturalHeight * crop;
		const sw = source.naturalWidth - sx * 2;
		const sh = source.naturalHeight - sy * 2;
		const ratio = sw / sh;

		// Taille à l'écran, avec une marge pour que l'aquarelle déborde du dessin.
		let h = Math.min(window.innerHeight * 0.56, 600);
		let w = h * ratio;
		if (w > window.innerWidth * 0.68) { w = window.innerWidth * 0.68; h = w / ratio; }
		const pad = h * 0.17;
		let W = Math.round(w * Math.min(window.devicePixelRatio || 1, 1.6));
		let H = Math.round(W / ratio);
		if (W * H > 440000) { const k = Math.sqrt(440000 / (W * H)); W = Math.round(W * k); H = Math.round(H * k); }
		const P = Math.round(pad * W / w);
		const scale = W / w;
		art.style.width = `${w + pad * 2}px`;
		art.style.height = `${h + pad * 2}px`;
		[wash, line].forEach((canvas) => { canvas.width = W + P * 2; canvas.height = H + P * 2; });

		const work = document.createElement("canvas");
		work.width = W;
		work.height = H;
		const workContext = work.getContext("2d", { willReadFrequently: true });
		workContext.fillStyle = "#fff";
		workContext.fillRect(0, 0, W, H);
		workContext.drawImage(source, sx, sy, sw, sh, 0, 0, W, H);
		const pixels = workContext.getImageData(0, 0, W, H).data;

		// L'encre : tout ce qui est plus sombre que le papier du dessin.
		const N = W * H;
		const luminance = new Uint8Array(N);
		const histogram = new Uint32Array(256);
		for (let i = 0; i < N; i++) {
			const o = i * 4;
			const value = (pixels[o] * 0.299 + pixels[o + 1] * 0.587 + pixels[o + 2] * 0.114) | 0;
			luminance[i] = value;
			histogram[value]++;
		}
		const paper = percentile(histogram, N, 0.6) - 10;
		const deep = Math.min(paper - 40, percentile(histogram, N, 0.008) + 10);
		const alpha = new Float32Array(N);
		for (let i = 0; i < N; i++) {
			const a = clamp((paper - luminance[i]) / (paper - deep));
			alpha[i] = a < 0.07 ? 0 : Math.pow(a, 0.8);
		}

		// Chaque tache d'encre est parcourue depuis son point le plus bas : le trait pousse comme une tige.
		const label = new Int32Array(N).fill(-1);
		const distance = new Int32Array(N);
		const queue = new Int32Array(N);
		const groups = [];
		const neighbours = (p, visit) => {
			const x = p % W;
			const y = (p - x) / W;
			for (let dy = -1; dy <= 1; dy++) {
				const ny = y + dy;
				if (ny < 0 || ny >= H) continue;
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx;
					if ((dx || dy) && nx >= 0 && nx < W) visit(ny * W + nx);
				}
			}
		};
		for (let i = 0; i < N; i++) {
			if (alpha[i] === 0 || label[i] >= 0) continue;
			const id = groups.length;
			let head = 0;
			let tail = 0;
			let seed = i;
			queue[tail++] = i;
			label[i] = id;
			while (head < tail) {
				const p = queue[head++];
				if (p > seed) seed = p;
				neighbours(p, (q) => {
					if (alpha[q] > 0 && label[q] < 0) { label[q] = id; queue[tail++] = q; }
				});
			}
			groups.push({ id, seed, size: tail, far: 0 });
		}
		if (!groups.length) return null;

		const reached = new Uint8Array(N);
		groups.forEach((group) => {
			let head = 0;
			let tail = 0;
			queue[tail++] = group.seed;
			reached[group.seed] = 1;
			distance[group.seed] = 0;
			while (head < tail) {
				const p = queue[head++];
				const next = distance[p] + 1;
				if (distance[p] > group.far) group.far = distance[p];
				neighbours(p, (q) => {
					if (!reached[q] && label[q] === group.id) { reached[q] = 1; distance[q] = next; queue[tail++] = q; }
				});
			}
		});

		const main = groups.reduce((best, group) => (group.size > best.size ? group : best), groups[0]);
		const speed = Math.max(1, main.far) / 0.8;
		groups.forEach((group) => {
			const seedY = Math.floor(group.seed / W);
			group.start = group === main ? 0 : Math.min(0.55, 0.04 + 0.55 * (1 - seedY / H)) + random() * 0.05;
		});
		const end = groups.reduce((most, group) => Math.max(most, group.start + group.far / speed), 0.01);

		let count = 0;
		for (let i = 0; i < N; i++) if (alpha[i] > 0) count++;
		const index = new Int32Array(count);
		const strength = new Float32Array(count);
		const time = new Float32Array(count);
		const ink = parseInk();
		const inkImage = lineContext.createImageData(W, H);
		const data = inkImage.data;
		const cell = Math.max(20, Math.round(H / 6));
		const columns = Math.ceil(W / cell);
		const cells = new Float32Array(columns * Math.ceil(H / cell) * 4);
		for (let i = 0, k = 0; i < N; i++) {
			if (alpha[i] === 0) continue;
			const group = groups[label[i]];
			const t = (group.start + distance[i] / speed) / end;
			index[k] = i;
			strength[k] = alpha[i];
			time[k] = t;
			k++;
			const o = i * 4;
			data[o] = ink[0];
			data[o + 1] = ink[1];
			data[o + 2] = ink[2];
			if (alpha[i] > 0.35) {
				const x = i % W;
				const c = (((i - x) / W / cell) | 0) * columns + ((x / cell) | 0);
				cells[c * 4] += 1;
				cells[c * 4 + 1] += x;
				cells[c * 4 + 2] += (i - x) / W;
				cells[c * 4 + 3] += t;
			}
		}

		// L'aquarelle : là où le trait finit (les fleurs), puis le long des tiges et des feuilles.
		const spots = [];
		for (let c = 0; c < cells.length / 4; c++) {
			const n = cells[c * 4];
			if (n < 12) continue;
			spots.push({ n, x: cells[c * 4 + 1] / n, y: cells[c * 4 + 2] / n, t: cells[c * 4 + 3] / n });
		}
		spots.sort((a, b) => b.n - a.n);
		const blooms = [];
		const far = (spot, gap) => blooms.every((bloom) => Math.hypot(bloom.cx - spot.x, bloom.cy - spot.y) > gap);
		const petals = PETALS.slice().sort(() => random() - 0.5);
		const leaf = LEAVES[Math.floor(random() * LEAVES.length)];
		spots.filter((spot) => spot.t > 0.5).forEach((spot) => {
			if (blooms.length < 3 && far(spot, cell * 1.3)) blooms.push(makeBloom(spot, cell * (0.95 + random() * 0.35), petals[blooms.length % 2], P));
		});
		let leaves = 0;
		spots.filter((spot) => spot.t > 0.12 && spot.t <= 0.5).forEach((spot) => {
			if (leaves < 2 && far(spot, cell * 1.1)) { blooms.push(makeBloom(spot, cell * (0.8 + random() * 0.3), leaf, P)); leaves++; }
		});

		return { W, H, P, scale, index, strength, time, inkImage, blooms, inkCanvas: Object.assign(document.createElement("canvas"), { width: W, height: H }) };
	}

	function makeBloom(spot, radius, color, P) {
		const shapes = Array.from({ length: 9 }, (_, n) => ({
			dx: (random() - 0.5) * radius * 0.5,
			dy: (random() - 0.5) * radius * 0.5,
			k: n === 0 ? 1 : 0.5 + random() * 0.45,
			alpha: n === 0 ? 0.1 : 0.05 + random() * 0.05,
			waves: Array.from({ length: 4 }, () => ({ f: 2 + Math.floor(random() * 5), a: 0.04 + random() * 0.1, phase: random() * 6.28, drift: (random() - 0.5) * 0.5 }))
		}));
		return { cx: spot.x, cy: spot.y, x: spot.x + P, y: spot.y + P, r: radius, color, at: spot.t, shapes };
	}

	function parseInk() {
		const value = getComputedStyle(root).getPropertyValue("--ink").trim() || "#1a2a7c";
		const hex = value.replace("#", "");
		const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
		return [0, 2, 4].map((o) => parseInt(full.slice(o, o + 2), 16) || 0);
	}

	function bloomPath(context, bloom, shape, radius, clock) {
		context.beginPath();
		for (let i = 0; i <= 56; i++) {
			const angle = (i / 56) * Math.PI * 2;
			let wobble = 1;
			shape.waves.forEach((wave) => { wobble += wave.a * Math.sin(angle * wave.f + wave.phase + clock * wave.drift); });
			const x = bloom.x + shape.dx + Math.cos(angle) * radius * wobble;
			const y = bloom.y + shape.dy + Math.sin(angle) * radius * wobble;
			if (i === 0) context.moveTo(x, y);
			else context.lineTo(x, y);
		}
		context.closePath();
	}

	// Le temps du trait n'est pas linéaire : il part vite et ralentit en arrivant aux fleurs.
	const drawn = (x) => 1 - Math.pow(1 - clamp(x), 1.7);
	const whenDrawn = (t) => 1 - Math.pow(1 - clamp(t), 1 / 1.7);

	function paint() {
		const d = drawing;
		const progress = drawn((clock - 0.1) / LINE);

		// Aquarelle
		washContext.clearRect(0, 0, wash.width, wash.height);
		washContext.globalCompositeOperation = dark ? "source-over" : "multiply";
		d.blooms.forEach((bloom) => {
			const age = clock - (0.1 + LINE * whenDrawn(bloom.at) + 0.06);
			if (age <= 0) return;
			const grow = 1 - Math.pow(1 - clamp(age / 0.95), 3);
			const appear = clamp(age / 0.3);
			washContext.fillStyle = bloom.color;
			washContext.strokeStyle = bloom.color;
			bloom.shapes.forEach((shape, n) => {
				const radius = bloom.r * shape.k * (0.2 + 0.8 * grow);
				washContext.globalAlpha = shape.alpha * appear * (dark ? 1.7 : 1.2);
				bloomPath(washContext, bloom, shape, radius, clock);
				washContext.fill();
				if (n === 0) {
					// Le pigment se dépose au bord en séchant.
					washContext.globalAlpha = 0.2 * appear;
					washContext.lineWidth = 1.4 * d.scale;
					washContext.stroke();
				}
			});
		});
		washContext.globalAlpha = 1;

		// Encre : un front qui avance, un peu plus sombre tant que le trait est frais.
		const data = d.inkImage.data;
		for (let k = 0; k < d.index.length; k++) {
			const reveal = (progress - d.time[k]) / FRONT;
			const o = d.index[k] * 4 + 3;
			if (reveal <= 0) { data[o] = 0; continue; }
			const fresh = reveal < 4 ? 1 - reveal / 4 : 0;
			const a = d.strength[k] * (reveal >= 1 ? 1 : reveal) * (1 + 0.35 * fresh);
			data[o] = a >= 1 ? 255 : a * 255;
		}
		const inkContext = d.inkCanvas.getContext("2d");
		inkContext.putImageData(d.inkImage, 0, 0);
		lineContext.clearRect(0, 0, line.width, line.height);
		lineContext.drawImage(d.inkCanvas, d.P, d.P);
	}

	function frame(now) {
		if (stopped) return;
		const delta = Math.min(0.1, (now - last) / 1000);
		last = now;
		if (drawing) {
			clock += delta * pace * (hurry ? 3.5 : 1);
			paint();
		}
		const finished = drawing ? clock > 0.1 + LINE + SETTLE : now - started > 1400 || hurry;
		if (finished && ready && !leaving) leave();
		requestAnimationFrame(frame);
	}

	function leave() {
		leaving = true;
		veil.classList.add("is-leaving");
		// La page commence à s'animer (le dépliant s'ouvre) pendant que la feuille se relève.
		window.portfolioLoaderDone = true;
		document.dispatchEvent(new Event("portfolio:loaded"));
		let done = false;
		const end = () => {
			if (done) return;
			done = true;
			stopped = true;
			veil.classList.remove("is-leaving");
			veil.classList.add("is-gone");
		};
		veil.addEventListener("animationend", (event) => { if (event.target === veil) end(); });
		setTimeout(end, 1000);
	}

	// En quittant la page, la feuille de papier revient couvrir l'écran, puis on change de page.
	function cover(url) {
		if (covering) return;
		covering = true;
		stopped = true;
		washContext.clearRect(0, 0, wash.width, wash.height);
		lineContext.clearRect(0, 0, line.width, line.height);
		veil.classList.remove("is-gone", "is-leaving");
		veil.classList.add("is-covering");
		let went = false;
		const go = () => {
			if (went) return;
			went = true;
			window.location.href = url;
		};
		veil.addEventListener("animationend", go, { once: true });
		setTimeout(go, 520);
	}

	// Retour arrière depuis le cache : la feuille se relève tout de suite.
	window.addEventListener("pageshow", (event) => {
		if (!event.persisted || !covering) return;
		covering = false;
		veil.classList.remove("is-covering");
		leaving = false;
		leave();
	});

	window.portfolioLoader = { cover };
})();

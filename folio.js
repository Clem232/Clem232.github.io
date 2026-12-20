// Le dépliant : une feuille pliée en accordéon, un projet par pli.
// La position du scroll est la seule source de vérité ; le reste en découle.
import * as THREE from "three";

const root = document.documentElement;
const folio = document.querySelector(".folio");
const stage = document.querySelector(".folio-stage");
const canvas = document.querySelector(".folio-canvas");
const hint = document.querySelector(".folio-hint");
const entries = [...document.querySelectorAll(".sommaire .entry")];

const WORDS = {
	fr: {
		kicker: "Travaux choisis, de 2024 à 2026",
		open: "Ouvrir le projet",
		visit: "Visiter le site",
		endTitle: "Je cherche un stage à partir du 1er février 2027.",
		endBody: "Deux à six mois, en Alsace, ailleurs en France ou à l’étranger.",
		endOpen: "Me contacter"
	},
	en: {
		kicker: "Selected work, 2024 to 2026",
		open: "Open project",
		visit: "Visit the site",
		endTitle: "I am looking for an internship from February 1, 2027.",
		endBody: "Two to six months, in Alsace, elsewhere in France or abroad.",
		endOpen: "Get in touch"
	}
};

const PANEL_SAMPLES = [0, 0.004, 0.01, 0.02, 0.04, 0.08, 0.16, 0.28, 0.42, 0.58, 0.72, 0.84, 0.92, 0.96, 0.98, 0.99, 0.996, 1];
const FOLD_NEAR = THREE.MathUtils.degToRad(58);
const FOLD_FAR = THREE.MathUtils.degToRad(70);
const FOLD_CLOSED = THREE.MathUtils.degToRad(86);
const SERIF = '"Inria Serif", Georgia, serif';

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const smooth = (value) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const between = (low, high, value) => smooth((value - low) / (high - low));
const mix = (a, b, t) => a + (b - a) * t;
const makeCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
// Décodées hors du fil principal : l'animation de chargement n'attend pas.
const loadImage = async (src) => {
	const image = new Image();
	image.src = src;
	await image.decode();
	return image;
};
const pause = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
// Dessiné par le processeur : la carte graphique reste libre pour l'animation de chargement.
const drawingContext = (target) => target.getContext("2d", { willReadFrequently: true });
const hexToRgb = (hex) => {
	const value = hex.trim().replace("#", "");
	return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
};

if (folio && canvas && root.classList.contains("has-folio")) {
	start().catch((error) => {
		console.error(error);
		root.classList.remove("has-folio");
		document.dispatchEvent(new Event("portfolio:folio-ready"));
	});
}

async function start() {
	const [grainImage, normalImage, images] = await Promise.all([
		loadImage("assets/paper/grain.webp"),
		loadImage("assets/paper/normal.webp"),
		Promise.all(entries.map((entry) => (entry.dataset.image ? loadImage(entry.dataset.image) : null))),
		...["300 120px", "400 40px", "700 40px", "italic 400 40px", "italic 300 40px"].map((style) => document.fonts.load(`${style} "Inria Serif"`))
	]);

	const panels = [
		{ kind: "cover" },
		...entries.map((entry, index) => ({ kind: "project", entry, image: images[index], layout: entry.dataset.layout, fit: entry.dataset.fit || "cover" })),
		{ kind: "end" }
	];
	const count = panels.length;
	folio.style.setProperty("--panels", count);

	// Impression
	const grainTile = makeCanvas(grainImage.width, grainImage.height);
	const grainContext = grainTile.getContext("2d", { willReadFrequently: true });
	grainContext.drawImage(grainImage, 0, 0);
	const speckleTile = makeCanvas(grainTile.width, grainTile.height);
	{
		// L'encre ne couvre jamais tout : les fibres les plus hautes restent blanches.
		const source = grainContext.getImageData(0, 0, grainTile.width, grainTile.height);
		const context = speckleTile.getContext("2d");
		const target = context.createImageData(grainTile.width, grainTile.height);
		for (let index = 0; index < source.data.length; index += 4) {
			target.data[index + 3] = clamp((source.data[index] - 248) / 7) * 120;
		}
		context.putImageData(target, 0, 0);
	}

	const palette = () => {
		const style = getComputedStyle(root);
		return {
			sheet: style.getPropertyValue("--sheet").trim(),
			ink: style.getPropertyValue("--ink").trim(),
			dark: root.classList.contains("dark-theme")
		};
	};

	function setFont(context, size, weight = 400, style = "normal") {
		context.font = `${style} ${weight} ${size}px ${SERIF}`;
	}

	function wrapLines(context, text, width) {
		const lines = [];
		let line = "";
		text.split(" ").forEach((word) => {
			const attempt = line ? `${line} ${word}` : word;
			if (context.measureText(attempt).width > width && line) {
				lines.push(line);
				line = word;
			} else {
				line = attempt;
			}
		});
		if (line) lines.push(line);
		return lines;
	}

	function fitTitle(context, text, width, largest, maxLines) {
		let size = largest;
		for (; size > 40; size -= 4) {
			setFont(context, size, 300);
			const lines = wrapLines(context, text, width);
			const widest = Math.max(...lines.map((line) => context.measureText(line).width));
			if (lines.length <= maxLines && widest <= width) break;
		}
		setFont(context, size, 300);
		return { size, lines: wrapLines(context, text, width) };
	}

	function drawLines(context, lines, x, y, leading, align = "left") {
		context.textAlign = align;
		lines.forEach((line, index) => context.fillText(line, x, y + index * leading));
		context.textAlign = "left";
		return y + (lines.length - 1) * leading;
	}

	function drawTitle(context, title, x, y, leading = 1.02) {
		setFont(context, title.size, 300);
		return drawLines(context, title.lines, x, y, title.size * leading);
	}

	function drawParagraph(context, text, x, y, width, size, options = {}) {
		setFont(context, size, options.weight || 400, options.style || "normal");
		return drawLines(context, wrapLines(context, text, width), x, y, size * (options.leading || 1.32), options.align);
	}

	function drawOpen(context, text, x, y, size, align) {
		setFont(context, size, 700);
		context.textAlign = align;
		context.fillText(text, x, y);
		const width = context.measureText(text).width;
		const start = align === "right" ? x - width : x;
		context.fillRect(start, y + size * 0.16, width, Math.max(2, size * 0.055));
		context.textAlign = "left";
	}

	// La plaque : l'image recadrée à sa place sur la feuille. La trame d'une seule encre est calculée
	// par la carte graphique (voir le shader des feuilles), ce qui permet de la « développer » en couleur.
	const plates = new Map();
	function preparePlate(panel, rect) {
		const { image, fit } = panel;
		const width = Math.round(rect.w);
		const height = Math.round(rect.h);
		const key = `${width}x${height}`;
		const cached = plates.get(panel);
		if (cached && cached.key === key) return cached;
		const sourceRatio = image.naturalWidth / image.naturalHeight;
		const targetRatio = rect.w / rect.h;
		let sx = 0, sy = 0, sw = image.naturalWidth, sh = image.naturalHeight;
		if (fit === "cover") {
			if (sourceRatio > targetRatio) { sw = sh * targetRatio; sx = (image.naturalWidth - sw) / 2; }
			else { sh = sw / targetRatio; sy = (image.naturalHeight - sh) * 0.3; }
		}
		const plate = makeCanvas(width, height);
		const plateContext = drawingContext(plate);
		plateContext.imageSmoothingQuality = "high";
		plateContext.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);

		// Calage de l'image : on étale ses valeurs avant de la tramer, sinon les visuels sombres bouchent.
		// Une vignette suffit pour l'histogramme.
		const probe = makeCanvas(Math.max(1, Math.round(width / 6)), Math.max(1, Math.round(height / 6)));
		const probeContext = probe.getContext("2d", { willReadFrequently: true });
		probeContext.drawImage(plate, 0, 0, probe.width, probe.height);
		const pixels = probeContext.getImageData(0, 0, probe.width, probe.height).data;
		const histogram = new Uint32Array(256);
		for (let index = 0; index < pixels.length; index += 4) {
			histogram[Math.round(pixels[index] * 0.3 + pixels[index + 1] * 0.59 + pixels[index + 2] * 0.11)]++;
		}
		const total = probe.width * probe.height;
		let low = 0;
		let high = 255;
		for (let sum = 0; low < 255 && sum + histogram[low] < total * 0.015; low++) sum += histogram[low];
		for (let sum = 0; high > 0 && sum + histogram[high] < total * 0.015; high--) sum += histogram[high];
		const result = { key, plate, low: low / 255, span: Math.max(high - low, 40) / 255, texture: null };
		cached?.texture?.dispose();
		plates.set(panel, result);
		return result;
	}

	function printImage(context, panel, rect) {
		return preparePlate(panel, rect);
	}

	function containedRect(panel, x, y, width, height) {
		const ratio = panel.image.naturalWidth / panel.image.naturalHeight;
		if (width / height > ratio) return { x, y, w: height * ratio, h: height };
		return { x, y, w: width, h: width / ratio };
	}

	function composeCover(context, words, W, H) {
		const margin = W * 0.05;
		drawParagraph(context, words.kicker, margin, margin + W * 0.03, W * 0.5, W * 0.03, { style: "italic" });
		const size = W > H ? W * 0.215 : W * 0.25;
		setFont(context, size, 300);
		drawLines(context, ["Klement", "Rrotaj"], margin - size * 0.03, H - margin - size * 0.98, size * 0.98);
		return null;
	}

	function composeEnd(context, words, W, H) {
		const margin = W * 0.05;
		const title = fitTitle(context, words.endTitle, W - margin * 2, W * 0.1, 4);
		const last = drawLines(context, title.lines, margin - 4, margin + title.size * 0.9, title.size * 1.04);
		drawParagraph(context, words.endBody, margin, last + title.size * 0.9, W * 0.62, W * 0.03, { style: "italic" });
		setFont(context, W * 0.055, 300);
		context.fillText("krrotaj@gmail.com", margin, H - margin);
		drawOpen(context, words.endOpen, W - margin, H - margin, W * 0.025, "right");
		return null;
	}

	// Une feuille sans image : la boîte à outils n'est pas un projet, on y lit la liste des outils.
	function composeList(context, panel, words, language, W, H) {
		const margin = W * 0.05;
		const upright = W < H;
		const name = panel.entry.querySelector(".entry-name").dataset[language];
		const note = panel.entry.querySelector(".entry-note").dataset[language];
		const meta = panel.entry.querySelector(".entry-meta").dataset[language];
		const tools = panel.entry.querySelector(".entry-tools").dataset[language].split("|");
		const body = upright ? W * 0.042 : W * 0.0265;
		const small = upright ? W * 0.034 : W * 0.0235;
		drawParagraph(context, meta, margin, margin + small * 0.82, W * 0.6, small, { style: "italic" });
		const title = fitTitle(context, name, W - margin * 2, upright ? W * 0.13 : W * 0.098, 2);
		const baseline = drawTitle(context, title, margin - 4, margin + small * 2.2 + title.size * 0.86);
		const listWidth = upright ? W - margin * 2 : W * 0.5;
		const row = upright ? W * 0.074 : W * 0.046;
		const size = upright ? W * 0.05 : W * 0.031;
		const thin = Math.max(1, W * 0.0011);
		let top = baseline + row * 0.85;
		const firstRow = top;
		tools.forEach((tool, index) => {
			context.fillRect(margin, top, listWidth, index === 0 ? thin * 2 : thin);
			setFont(context, size, 300);
			context.fillText(tool, margin, top + row * 0.68);
			top += row;
		});
		context.fillRect(margin, top, listWidth, thin);
		if (upright) drawParagraph(context, note, margin, top + row * 0.9, W - margin * 2, body);
		else drawParagraph(context, note, W * 0.6, firstRow + body * 1.1, W * 0.35, body);
		drawOpen(context, language === "en" ? "Open the tools" : "Ouvrir les outils", W - margin, H - margin, upright ? W * 0.036 : body, "right");
		return null;
	}

	function composeProject(context, panel, words, language, W, H, colors) {
		if (panel.layout === "list") return composeList(context, panel, words, language, W, H);
		const margin = W * 0.05;
		const name = panel.entry.querySelector(".entry-name").dataset[language];
		const note = panel.entry.querySelector(".entry-note").dataset[language];
		const metaNode = panel.entry.querySelector(".entry-meta");
		const meta = metaNode.dataset[language] || metaNode.textContent;
		const open = panel.entry.target === "_blank" ? words.visit : words.open;
		let rect;

		if (W < H) {
			const height = H * 0.5;
			rect = panel.fit === "contain"
				? containedRect(panel, margin, margin, W - margin * 2, height - margin)
				: { x: 0, y: 0, w: W, h: height };
			let y = height + W * 0.1;
			const title = fitTitle(context, name, W - margin * 2, W * 0.13, 2);
			y = drawTitle(context, title, margin - 3, y);
			y = drawParagraph(context, note, margin, y + W * 0.072, W - margin * 2, W * 0.042);
			drawParagraph(context, meta, margin, H - margin, W * 0.5, W * 0.034, { style: "italic" });
			drawOpen(context, open, W - margin, H - margin, W * 0.036, "right");
			return { rect, plate: printImage(context, panel, rect, colors) };
		}

		const body = W * 0.0265;
		const small = W * 0.0235;

		if (panel.layout === "plate-top") {
			const height = Math.min(W / (panel.image.naturalWidth / panel.image.naturalHeight), H * 0.585);
			rect = { x: 0, y: 0, w: W, h: height };
			const title = fitTitle(context, name, W * 0.5, W * 0.078, 2);
			const baseline = height + margin + title.size * 0.82;
			drawTitle(context, title, margin - 3, baseline);
			drawParagraph(context, note, W * 0.56, height + margin + body * 0.82, W * 0.39, body);
			drawParagraph(context, meta, margin, H - margin, W * 0.45, small, { style: "italic" });
			drawOpen(context, open, W - margin, H - margin, body, "right");
		} else if (panel.layout === "plate-inset") {
			const title = fitTitle(context, name, W - margin * 2, W * 0.098, 1);
			drawTitle(context, title, margin - 4, margin + title.size * 0.86, 1);
			const top = margin + title.size * 1.28;
			rect = containedRect(panel, margin, top, W * 0.62, H - top - margin);
			rect.y = H - margin - rect.h;
			const textX = margin + W * 0.62 + margin;
			drawParagraph(context, note, textX, top + body * 0.82, W - textX - margin, body);
			setFont(context, small, 400, "italic");
			const metaLines = wrapLines(context, meta, W - textX - margin).length;
			drawParagraph(context, meta, textX, H - margin - body * 2.2 - (metaLines - 1) * small * 1.32, W - textX - margin, small, { style: "italic" });
			drawOpen(context, open, W - margin, H - margin, body, "right");
		} else if (panel.layout === "plate-left") {
			rect = containedRect(panel, margin, margin, W * 0.5, H - margin * 2);
			const textX = rect.x + rect.w + margin * 1.5;
			const width = W - textX - margin;
			drawParagraph(context, meta, textX, margin + small * 0.82, width, small, { style: "italic" });
			const title = fitTitle(context, name, width, W * 0.09, 3);
			const noteLines = (() => { setFont(context, body, 400); return wrapLines(context, note, width).length; })();
			const noteTop = H - margin * 2 - body * 1.32 * noteLines - body;
			drawParagraph(context, note, textX, noteTop, width, body);
			drawTitle(context, title, textX - 3, noteTop - body * 1.6 - (title.lines.length - 1) * title.size * 1.02);
			drawOpen(context, open, textX, H - margin, body, "left");
		} else {
			rect = containedRect(panel, W * 0.45, margin, W * 0.55 - margin, H - margin * 2);
			rect.x = W - margin - rect.w;
			const width = W * 0.45 - margin * 1.7;
			drawParagraph(context, meta, margin, margin + small * 0.82, width, small, { style: "italic" });
			const title = fitTitle(context, name, width, W * 0.082, 3);
			const noteLines = (() => { setFont(context, body, 400); return wrapLines(context, note, width).length; })();
			const noteTop = H - margin * 2 - body * 1.32 * noteLines - body;
			drawParagraph(context, note, margin, noteTop, width, body);
			drawTitle(context, title, margin - 3, noteTop - body * 1.6 - (title.lines.length - 1) * title.size * 1.02);
			drawOpen(context, open, margin, H - margin, body, "left");
		}
		return { rect, plate: printImage(context, panel, rect, colors) };
	}

	function printPanel(panel, W, H, language, colors) {
		const words = WORDS[language];
		const sheet = makeCanvas(W, H);
		const sheetContext = drawingContext(sheet);
		sheetContext.fillStyle = colors.sheet;
		sheetContext.fillRect(0, 0, W, H);

		const ink = makeCanvas(W, H);
		const context = drawingContext(ink);
		context.fillStyle = colors.ink;
		context.textBaseline = "alphabetic";
		context.fontKerning = "normal";

		const printed = panel.kind === "cover"
			? composeCover(context, words, W, H)
			: panel.kind === "end"
				? composeEnd(context, words, W, H)
				: composeProject(context, panel, words, language, W, H, colors);

		context.globalCompositeOperation = "destination-out";
		context.fillStyle = context.createPattern(speckleTile, "repeat");
		context.fillRect(0, 0, W, H);

		sheetContext.drawImage(ink, 0, 0);
		sheetContext.globalCompositeOperation = "multiply";
		sheetContext.fillStyle = sheetContext.createPattern(grainTile, "repeat");
		sheetContext.fillRect(0, 0, W, H);

		// Le pli marque le papier sur les deux bords.
		sheetContext.globalCompositeOperation = "source-over";
		[[0, 1], [W, -1]].forEach(([x, direction]) => {
			const crease = sheetContext.createLinearGradient(x, 0, x + direction * W * 0.022, 0);
			crease.addColorStop(0, colors.dark ? "rgba(0,0,0,.34)" : "rgba(40,44,70,.13)");
			crease.addColorStop(1, "rgba(40,44,70,0)");
			sheetContext.fillStyle = crease;
			sheetContext.fillRect(direction > 0 ? 0 : W - W * 0.022, 0, W * 0.022, H);
		});
		return { sheet, printed };
	}

	// Scène
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.setClearColor(0x000000, 0);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.VSMShadowMap;

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 80);
	scene.add(new THREE.AmbientLight(0xffffff, 2.05));

	const sun = new THREE.DirectionalLight(0xffffff, 1.55);
	sun.castShadow = true;
	sun.shadow.mapSize.set(1024, 1024);
	sun.shadow.camera.left = -7;
	sun.shadow.camera.right = 7;
	sun.shadow.camera.top = 7;
	sun.shadow.camera.bottom = -7;
	sun.shadow.camera.near = 0.5;
	sun.shadow.camera.far = 22;
	sun.shadow.radius = 5;
	sun.shadow.blurSamples = 12;
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.012;
	scene.add(sun, sun.target);
	sun.target.position.set(0, 0.45, 0);

	const ground = new THREE.Mesh(
		new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
		new THREE.ShadowMaterial({ transparent: true, opacity: 0.3 })
	);
	ground.position.y = -0.002;
	ground.receiveShadow = true;
	scene.add(ground);

	const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
	const normalTexture = new THREE.Texture(normalImage);
	normalTexture.wrapS = normalTexture.wrapT = THREE.RepeatWrapping;
	normalTexture.colorSpace = THREE.NoColorSpace;
	normalTexture.anisotropy = maxAnisotropy;
	normalTexture.needsUpdate = true;

	const backMaterial = new THREE.MeshStandardMaterial({
		roughness: 0.96,
		metalness: 0,
		normalMap: normalTexture,
		normalScale: new THREE.Vector2(0.5, 0.5),
		side: THREE.BackSide
	});

	const blankColor = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
	blankColor.needsUpdate = true;

	// Le grain du papier, lu tel quel (valeurs sRGB) pour imprimer l'encre comme le fait la toile 2D.
	const grainTexture = new THREE.Texture(grainImage);
	grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping;
	grainTexture.colorSpace = THREE.NoColorSpace;
	grainTexture.needsUpdate = true;
	const shared = {
		uGrain: { value: grainTexture },
		uGrainRepeat: { value: new THREE.Vector2(1, 1) },
		uInk: { value: new THREE.Vector3(0.1, 0.16, 0.49) },
		uDark: { value: 0 }
	};

	const sheets = panels.map((panel, index) => {
		const columns = PANEL_SAMPLES.length;
		const geometry = new THREE.BufferGeometry();
		const positions = new Float32Array(columns * 2 * 3);
		const normals = new Float32Array(columns * 2 * 3);
		const uvs = new Float32Array(columns * 2 * 2);
		const faces = [];
		PANEL_SAMPLES.forEach((t, column) => {
			uvs.set([t, 0, t, 1], column * 4);
			if (column < columns - 1) {
				const a = column * 2;
				faces.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
			}
		});
		geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
		geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
		geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
		geometry.setIndex(faces);

		const uniforms = {
			...shared,
			uColor: { value: blankColor },
			uRect: { value: new THREE.Vector4(2, 2, 0, 0) },
			uPlate: { value: new THREE.Vector2(1, 1) },
			uLevels: { value: new THREE.Vector2(0, 1) },
			uReveal: { value: 0 }
		};
		const material = new THREE.MeshStandardMaterial({
			roughness: 0.94,
			metalness: 0,
			normalMap: normalTexture,
			normalScale: new THREE.Vector2(0.5, 0.5),
			side: THREE.FrontSide,
			shadowSide: THREE.DoubleSide
		});
		material.onBeforeCompile = (shader) => {
			Object.assign(shader.uniforms, uniforms);
			shader.fragmentShader = shader.fragmentShader
				.replace("#include <common>", `#include <common>
				uniform sampler2D uColor;
				uniform sampler2D uGrain;
				uniform vec4 uRect;
				uniform vec2 uPlate;
				uniform vec2 uLevels;
				uniform vec2 uGrainRepeat;
				uniform vec3 uInk;
				uniform float uDark;
				uniform float uReveal;
				vec3 folioLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }`)
				.replace("#include <map_fragment>", `#include <map_fragment>
				vec2 plateUv = (vMapUv - uRect.xy) / max(uRect.zw, vec2(0.0001));
				if (plateUv.x >= 0.0 && plateUv.x <= 1.0 && plateUv.y >= 0.0 && plateUv.y <= 1.0) {
					// Trame d'une seule encre, à 45°, comme sur une presse. Au repos la photo n'existe qu'en points ;
					// quand le pli s'ouvre, les points grossissent et prennent la couleur de l'image.
					vec3 photo = texture2D(uColor, plateUv).rgb;
					float light = pow(clamp((dot(photo, vec3(0.3, 0.59, 0.11)) - uLevels.x) / uLevels.y, 0.0, 1.0), 0.68);
					float tone = mix(1.0 - light, light, uDark);
					vec2 px = vec2(plateUv.x, 1.0 - plateUv.y) * uPlate / 6.5;
					vec2 cell = fract(vec2(px.x + px.y, px.y - px.x) * 0.70710678) - 0.5;
					float dist = length(cell) * 1.41421356;
					float grow = smoothstep(0.0, 0.85, uReveal);
					float radius = mix(sqrt(tone) * 0.9, 1.6, grow * grow);
					float blur = fwidth(dist);
					float cover = clamp((radius - dist) / max(0.2307, blur) + 0.5, 0.0, 1.0);
					// Vue de loin, la trame se fond en teinte moyenne au lieu de moirer.
					cover = mix(cover, min(1.0, 1.5708 * radius * radius), smoothstep(0.35, 0.9, blur));
					vec3 grain = texture2D(uGrain, vMapUv * uGrainRepeat).rgb;
					float fibre = clamp((grain.r * 255.0 - 248.0) / 7.0, 0.0, 1.0) * 0.47 * (1.0 - grow * 0.6);
					cover *= 1.0 - fibre;
					vec3 inked = mix(uInk, photo, smoothstep(0.12, 0.9, uReveal)) * grain;
					diffuseColor.rgb = mix(diffuseColor.rgb, folioLinear(inked), cover);
				}`);
		};
		material.customProgramCacheKey = () => "folio-sheet";

		const front = new THREE.Mesh(geometry, material);
		const back = new THREE.Mesh(geometry, backMaterial);
		front.castShadow = true;
		front.receiveShadow = true;
		back.receiveShadow = true;
		front.frustumCulled = false;
		back.frustumCulled = false;
		front.userData.index = index;
		scene.add(front, back);
		return { panel, geometry, positions, normals, material, uniforms, front, hover: 0, reveal: 0 };
	});
	const fronts = sheets.map((sheet) => sheet.front);

	let portrait = null;
	let panelWidth = 1.25;

	function textureFrom(source) {
		const texture = new THREE.CanvasTexture(source);
		texture.colorSpace = THREE.SRGBColorSpace;
		texture.anisotropy = maxAnisotropy;
		return texture;
	}

	// Une feuille à la fois, pour laisser la page respirer ; elles changent toutes ensemble à la fin.
	let printRun = 0;
	async function printAll() {
		const run = ++printRun;
		const language = root.lang === "en" ? "en" : "fr";
		const colors = palette();
		const small = Math.min(window.innerWidth, window.innerHeight) < 620;
		const upright = window.innerWidth / window.innerHeight < 0.82;
		const W = upright ? (small ? 800 : 1000) : (small ? 1000 : 1500);
		const H = upright ? Math.round(W * 1.3) : Math.round(W / 1.25);

		const prints = [];
		for (const { panel } of sheets) {
			await pause();
			if (run !== printRun) return;
			const { sheet, printed } = printPanel(panel, W, H, language, colors);
			const map = textureFrom(sheet);
			renderer.initTexture(map);
			const plate = printed?.plate;
			if (plate && !plate.texture) {
				// Valeurs brutes : le shader en tire la luminance, puis convertit la couleur lui-même.
				plate.texture = new THREE.CanvasTexture(plate.plate);
				plate.texture.colorSpace = THREE.NoColorSpace;
				plate.texture.anisotropy = maxAnisotropy;
				renderer.initTexture(plate.texture);
			}
			prints.push({ map, printed });
		}

		portrait = upright;
		panelWidth = portrait ? 1 / 1.3 : 1.25;
		normalTexture.repeat.set(portrait ? 1.3 : 2.1, portrait ? 1.7 : 1.7);
		backMaterial.color.set(colors.sheet);

		const [red, green, blue] = hexToRgb(colors.ink);
		shared.uInk.value.set(red / 255, green / 255, blue / 255);
		shared.uDark.value = colors.dark ? 1 : 0;
		shared.uGrainRepeat.value.set(W / grainImage.width, H / grainImage.height);

		sheets.forEach((item, index) => {
			const { map, printed } = prints[index];
			const previous = item.material.map;
			item.material.map = map;
			previous?.dispose();
			if (!previous) item.material.needsUpdate = true;
			if (printed) {
				const plate = printed.plate;
				item.uniforms.uColor.value = plate.texture;
				item.uniforms.uPlate.value.set(plate.plate.width, plate.plate.height);
				item.uniforms.uLevels.value.set(plate.low, plate.span);
				item.uniforms.uRect.value.set(printed.rect.x / W, 1 - (printed.rect.y + printed.rect.h) / H, printed.rect.w / W, printed.rect.h / H);
			} else {
				item.uniforms.uColor.value = blankColor;
				item.uniforms.uRect.value.set(2, 2, 0, 0);
			}
		});
		ground.material.color.set(colors.dark ? "#000000" : colors.ink);
		ground.material.opacity = colors.dark ? 0.62 : 0.3;
	}

	// État
	const state = { focus: 0, target: 0, open: 1, mouseX: 0, mouseY: 0, mouseTargetX: 0, mouseTargetY: 0, leaving: 0, squeeze: 0 };
	let stageTop = 0;
	let stageRange = 1;
	let viewWidth = 1;
	let viewHeight = 1;
	let frameRequest = 0;
	let lastFrame = 0;
	let hovered = -1;
	let pointerDirty = false;
	const pointer = new THREE.Vector2(9, 9);
	const raycaster = new THREE.Raycaster();
	let intro = null;
	let zoom = 0; // 1 : on entre dans une feuille ; 0 : on en ressort
	let leavingAction = null;
	let ready = false;
	let current = -1;

	const headings = new Float32Array(count);
	const bows = new Float32Array(count);
	const sampleX = new Float32Array(count * PANEL_SAMPLES.length);
	const sampleZ = new Float32Array(count * PANEL_SAMPLES.length);

	function headingAt(index, t) {
		const base = headings[index];
		const radius = 0.012;
		let heading = base;
		if (t < radius && index > 0) heading = mix((headings[index - 1] + base) / 2, base, smooth(t / radius));
		if (t > 1 - radius && index < count - 1) heading = mix((headings[index + 1] + base) / 2, base, smooth((1 - t) / radius));
		const edge = smooth(Math.min(t, 1 - t) / 0.1);
		return heading + bows[index] * Math.cos(Math.PI * t) * edge;
	}

	function foldStrip() {
		const leave = smooth(state.leaving);
		for (let index = 0; index < count; index++) {
			const distance = Math.abs(index - state.focus);
			const sign = index % 2 ? -1 : 1;
			let angle = FOLD_NEAR * smooth(distance) + (FOLD_FAR - FOLD_NEAR) * smooth(distance - 1);
			angle *= 1 - sheets[index].hover * 0.2;
			// Feuilletée vite, la feuille se resserre comme un accordéon ; en partant vers un projet,
			// tout se replie autour du pli ouvert.
			const away = clamp((distance - 0.3) * 1.6);
			angle = mix(angle, FOLD_CLOSED, Math.max(state.squeeze * away, leave * away));
			headings[index] = sign * mix(FOLD_CLOSED, angle, state.open);
			bows[index] = sign * 0.022 * (0.45 + clamp(distance));
		}

		const focusPoint = clamp(state.focus + 0.5, 0, count - 0.0001);
		const focusIndex = Math.floor(focusPoint);
		const focusT = focusPoint - focusIndex;
		const columns = PANEL_SAMPLES.length;
		let x = 0;
		let z = 0;
		let anchorX = 0;
		let anchorZ = 0;
		for (let index = 0; index < count; index++) {
			let previousT = 0;
			let previousHeading = headingAt(index, 0);
			for (let column = 0; column < columns; column++) {
				const t = PANEL_SAMPLES[column];
				const heading = headingAt(index, t);
				const lastX = x;
				const lastZ = z;
				if (column > 0) {
					const middle = (heading + previousHeading) / 2;
					const step = (t - previousT) * panelWidth;
					x += Math.cos(middle) * step;
					z -= Math.sin(middle) * step;
				}
				if (index === focusIndex && column > 0 && previousT <= focusT && t >= focusT) {
					const ratio = (focusT - previousT) / Math.max(t - previousT, 0.00001);
					anchorX = mix(lastX, x, ratio);
					anchorZ = mix(lastZ, z, ratio);
				}
				sampleX[index * columns + column] = x;
				sampleZ[index * columns + column] = z;
				previousT = t;
				previousHeading = heading;
			}
		}

		sheets.forEach((sheet, index) => {
			for (let column = 0; column < columns; column++) {
				const heading = headingAt(index, PANEL_SAMPLES[column]);
				const px = sampleX[index * columns + column] - anchorX;
				const pz = sampleZ[index * columns + column] - anchorZ;
				const nx = Math.sin(heading);
				const nz = Math.cos(heading);
				const offset = column * 6;
				sheet.positions.set([px, 0, pz, px, 1, pz], offset);
				sheet.normals.set([nx, 0, nz, nx, 0, nz], offset);
			}
			sheet.geometry.attributes.position.needsUpdate = true;
			sheet.geometry.attributes.normal.needsUpdate = true;
			sheet.geometry.computeBoundingSphere();
		});
	}

	function placeCamera() {
		const aspect = viewWidth / viewHeight;
		const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
		const heightShare = portrait ? 0.6 : 0.635;
		const widthShare = portrait ? 0.82 : 0.56;
		const distance = Math.max(1 / heightShare / (2 * tangent), panelWidth / widthShare / (2 * tangent * aspect));
		const eased = smooth(state.leaving);
		const near = distance * mix(1, 0.5, eased);
		const sway = 1 - eased;
		camera.position.set(state.mouseX * 0.14 * sway, mix(0.52 + near * 0.105 + state.mouseY * 0.05, 0.5, eased), near);
		camera.lookAt(state.mouseX * 0.02 * sway, mix(portrait ? 0.56 : 0.485, 0.5, eased), 0);
		sun.position.set(-3.1 + state.mouseX * 1.5, 4.2 + state.mouseY * 0.8, 5.2);
	}

	function measure() {
		const bounds = stage.getBoundingClientRect();
		viewWidth = Math.max(1, Math.round(bounds.width));
		viewHeight = Math.max(1, Math.round(bounds.height));
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(viewWidth, viewHeight, false);
		camera.aspect = viewWidth / viewHeight;
		camera.updateProjectionMatrix();
		stageTop = folio.getBoundingClientRect().top + window.scrollY;
		stageRange = Math.max(1, folio.offsetHeight - viewHeight);
	}

	function readScroll() {
		const raw = clamp((window.scrollY - stageTop) / stageRange) * (count - 1);
		const whole = Math.min(Math.floor(raw), count - 1);
		state.target = whole + between(0.14, 0.86, raw - whole);
		const nearest = Math.round(state.target);
		if (nearest !== current) {
			current = nearest;
			entries.forEach((entry, index) => {
				if (index + 1 === nearest) entry.setAttribute("aria-current", "true");
				else entry.removeAttribute("aria-current");
			});
		}
	}

	function panelScroll(index) {
		return stageTop + (stageRange * clamp(index, 0, count - 1)) / (count - 1);
	}

	function goToPanel(index) {
		window.scrollTo({ top: panelScroll(index), behavior: "instant" });
	}

	function schedule() {
		if (ready && !frameRequest) frameRequest = requestAnimationFrame(frame);
	}

	function damp(owner, key, target, speed, delta) {
		const value = owner[key] + (target - owner[key]) * (1 - Math.exp(-speed * delta));
		if (Math.abs(target - value) < 0.0006) {
			owner[key] = target;
			return false;
		}
		owner[key] = value;
		return true;
	}

	function pickPanel() {
		if (pointer.x > 2) return -1;
		raycaster.setFromCamera(pointer, camera);
		const hit = raycaster.intersectObjects(fronts, false)[0];
		return hit ? hit.object.userData.index : -1;
	}

	function frame(now) {
		frameRequest = 0;
		const delta = Math.min(0.25, (now - lastFrame) / 1000 || 0.016);
		lastFrame = now;
		// Après une image lente, l'animation reprend où elle en était au lieu de sauter.
		const step = Math.min(delta, 0.04);
		let active = false;

		// Le dépliant attend que l'écran de chargement se soit levé pour s'ouvrir.
		if (intro && !(root.classList.contains("has-loader") && !window.portfolioLoaderDone)) {
			intro.time += step / intro.duration;
			const t = clamp(intro.time);
			const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
			state.open = mix(intro.from, 1, eased);
			if (t >= 1) intro = null;
			active = true;
		}

		const before = state.focus;
		active = damp(state, "focus", state.target, 7.5, delta) || active;
		const speed = Math.abs(state.focus - before) / Math.max(delta, 0.001);
		active = damp(state, "squeeze", zoom ? 0 : clamp(speed * 0.07, 0, 0.3), 5, delta) || active;
		active = damp(state, "mouseX", state.mouseTargetX, 4, delta) || active;
		active = damp(state, "mouseY", state.mouseTargetY, 4, delta) || active;

		if (pointerDirty) {
			pointerDirty = false;
			const picked = pickPanel();
			if (picked !== hovered) {
				hovered = picked;
				canvas.style.cursor = dragging ? "grabbing" : hovered >= 0 ? "pointer" : "grab";
			}
		}

		sheets.forEach((sheet, index) => {
			const isHovered = hovered === index && Math.abs(index - state.focus) > 0.4;
			active = damp(sheet, "hover", isHovered ? 1 : 0, 9, delta) || active;
			const focused = 1 - between(0.08, 0.62, Math.abs(index - state.focus));
			const wanted = Math.max(focused, hovered === index ? 1 : 0);
			active = damp(sheet, "reveal", wanted, 6, delta) || active;
			sheet.uniforms.uReveal.value = sheet.reveal;
		});

		if (state.leaving !== zoom) {
			state.leaving = clamp(state.leaving + (zoom ? step : -step) / 0.6);
			active = true;
			// La page suivante est demandée en cours de route : elle arrive quand la feuille remplit l'écran.
			if (leavingAction && state.leaving >= 0.5) {
				const action = leavingAction;
				leavingAction = null;
				action();
			}
		}

		foldStrip();
		placeCamera();
		renderer.render(scene, camera);
		if (active) schedule();
	}

	function openPanel(index) {
		const panel = panels[index];
		if (panel.kind === "cover") return goToPanel(1);
		if (panel.kind === "end") return document.querySelector("#contact").scrollIntoView({ behavior: "instant" });
		if (panel.entry.target === "_blank") return panel.entry.click();
		leavingAction = () => panel.entry.click();
		zoom = 1;
		schedule();
	}

	// Interactions
	let dragging = false;
	let dragStartX = 0;
	let dragStartY = 0;
	let dragScroll = 0;
	let dragMoved = false;
	const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

	function setPointer(event) {
		const bounds = canvas.getBoundingClientRect();
		pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
		pointerDirty = true;
	}

	canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		dragging = true;
		dragMoved = false;
		dragStartX = event.clientX;
		dragStartY = event.clientY;
		dragScroll = window.scrollY;
		canvas.setPointerCapture(event.pointerId);
		canvas.style.cursor = "grabbing";
	});

	canvas.addEventListener("pointermove", (event) => {
		setPointer(event);
		if (finePointer) {
			state.mouseTargetX = pointer.x;
			state.mouseTargetY = pointer.y;
		}
		if (dragging) {
			const offset = event.clientX - dragStartX;
			if (Math.abs(offset) > 6 || Math.abs(event.clientY - dragStartY) > 6) dragMoved = true;
			if (Math.abs(offset) > 6) {
				// Un pli entier parcouru à l'écran correspond à un pli de scroll.
				const screenPanel = viewWidth * (portrait ? 0.82 : 0.56);
				const perPanel = stageRange / (count - 1);
				window.scrollTo({ top: dragScroll - (offset / screenPanel) * perPanel, behavior: "instant" });
			}
		}
		schedule();
	});

	function endDrag(event) {
		if (!dragging) return;
		dragging = false;
		canvas.style.cursor = hovered >= 0 ? "pointer" : "grab";
		if (event.type === "pointerup" && !dragMoved) {
			setPointer(event);
			const picked = pickPanel();
			if (picked >= 0) {
				if (Math.abs(picked - state.target) < 0.5) openPanel(picked);
				else goToPanel(picked);
			}
		}
		// Une feuille lâchée entre deux plis suit le geste dès qu'il est franc.
		if (dragMoved) {
			const perPanel = stageRange / (count - 1);
			const startPanel = Math.round((dragScroll - stageTop) / perPanel);
			const travelled = (window.scrollY - dragScroll) / perPanel;
			const step = Math.round(travelled) || (Math.abs(travelled) > 0.14 ? Math.sign(travelled) : 0);
			goToPanel(startPanel + step);
		}
	}
	canvas.addEventListener("pointerup", endDrag);
	canvas.addEventListener("pointercancel", endDrag);
	canvas.addEventListener("pointerleave", () => {
		pointer.set(9, 9);
		pointerDirty = true;
		state.mouseTargetX = 0;
		state.mouseTargetY = 0;
		schedule();
	});

	window.addEventListener("scroll", () => {
		readScroll();
		if (window.scrollY > stageTop + 8) hint?.classList.add("is-gone");
		schedule();
	}, { passive: true });

	window.addEventListener("keydown", (event) => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		if (window.scrollY > stageTop + stageRange + 4) return;
		if (event.target.closest?.("input, textarea, select")) return;
		event.preventDefault();
		goToPanel(Math.round(state.target) + (event.key === "ArrowRight" ? 1 : -1));
	});

	let previewTimer = 0;
	entries.forEach((entry, index) => {
		entry.addEventListener("focus", () => goToPanel(index + 1));
		if (!finePointer) return;
		entry.addEventListener("pointerenter", () => {
			clearTimeout(previewTimer);
			previewTimer = setTimeout(() => goToPanel(index + 1), 130);
		});
		entry.addEventListener("pointerleave", () => clearTimeout(previewTimer));
	});

	// En revenant d'une page projet, on ressort de la feuille de ce projet.
	function comeBack(project) {
		const index = entries.findIndex((entry) => [`project.html?project=${project}`, `${project}.html`].includes(entry.getAttribute("href")));
		if (index >= 0) goToPanel(index + 1);
		readScroll();
		state.focus = state.target;
		sheets.forEach((sheet, position) => {
			sheet.reveal = 1 - between(0.08, 0.62, Math.abs(position - state.focus));
		});
		if (index >= 0) state.leaving = 1;
		return index >= 0;
	}
	function returnedFrom() {
		let project = null;
		try {
			project = sessionStorage.getItem("portfolio-retour");
			sessionStorage.removeItem("portfolio-retour");
		} catch {}
		return project;
	}

	window.addEventListener("pageshow", (event) => {
		if (!event.persisted) return;
		zoom = 0;
		leavingAction = null;
		comeBack(returnedFrom());
		schedule();
	});

	let resizeTimer = 0;
	const onResize = () => {
		measure();
		readScroll();
		schedule();
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => {
			const nextPortrait = window.innerWidth / window.innerHeight < 0.82;
			if (nextPortrait !== portrait) reprint();
		}, 200);
	};

	const reprint = () => printAll().then(schedule);
	document.addEventListener("portfolio:language", reprint);
	document.addEventListener("portfolio:theme", reprint);

	await printAll();
	measure();
	const returning = comeBack(returnedFrom() || new URLSearchParams(location.search).get("projet"));

	// Première visite : le dépliant s'ouvre quand la fleur s'efface (loader.js).
	if (root.classList.contains("has-loader") && !returning && window.scrollY < stageTop + 8) {
		intro = { time: 0, from: 0, duration: 1.7 };
		state.open = 0;
	}

	// Tout est compilé et dessiné une première fois avant de se montrer.
	await renderer.compileAsync(scene, camera);
	ready = true;
	frame(performance.now());
	new ResizeObserver(onResize).observe(stage);
	canvas.classList.add("is-ready");
	document.addEventListener("portfolio:loaded", schedule);
	document.dispatchEvent(new Event("portfolio:folio-ready"));
}

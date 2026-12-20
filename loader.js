// Première arrivée : une fleur pousse à l'encre depuis la tige, l'aquarelle se pose, puis la page apparaît.
// Le trait et le lavis sont deux images déjà prêtes (assets/botanical/*-encre.webp, *-lavis.webp), animées
// seulement en transform et en opacité : le dessin reste fluide pendant que le dépliant se prépare.
// D'une page à l'autre, il n'y a pas d'écran de chargement : voir @view-transition dans portfolio.css.
(() => {
	const root = document.documentElement;
	const veil = document.querySelector(".loader");
	if (!veil || !root.classList.contains("has-loader")) return;

	const FLOWERS = ["botanical-flowers", "calla-lilies", "ink-dahlia", "ink-flower-branch", "leafy-willow", "water-lilies", "wild-daisies"];
	const flower = `assets/botanical/${FLOWERS[Math.floor(Math.random() * FLOWERS.length)]}`;
	const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	const heard = (target, ...types) => new Promise((resolve) => types.forEach((type) => target.addEventListener(type, resolve, { once: true })));
	const load = (src) => { const image = new Image(); image.src = src; return image.decode().then(() => image); };

	const drawn = Promise.all([load(`${flower}-encre.webp`), load(`${flower}-lavis.webp`)]).then(([, wash]) => {
		const art = document.createElement("div");
		art.className = "loader-flower";
		art.innerHTML = '<div class="loader-reveal"><div class="loader-ink"></div></div>';
		art.querySelector(".loader-ink").style.maskImage = `url("${flower}-encre.webp")`;
		wash.className = "loader-wash";
		wash.alt = "";
		art.prepend(wash);
		veil.append(art);
		return wait(1250);
	}).catch(() => {});

	// Un clic ou une touche passe le dessin ; le dépliant, lui, doit être prêt.
	const seen = Promise.race([drawn, heard(window, "pointerdown", "keydown")]);
	Promise.race([Promise.all([seen, heard(document, "portfolio:folio-ready")]), wait(7000)]).then(() => {
		try { sessionStorage.setItem("portfolio-unfolded", "1"); } catch {}
		window.portfolioLoaderDone = true;
		document.dispatchEvent(new Event("portfolio:loaded"));
		veil.addEventListener("animationend", (event) => { if (event.target === veil) veil.remove(); });
		veil.classList.add("is-leaving");
	});
})();

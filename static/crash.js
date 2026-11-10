// Crash — le point d'explosion est tiré et gardé secret par le serveur.
// Ici on anime la courbe et on interroge le serveur pour savoir si ça a explosé.

const VITESSE = 0.07;
const champ = champMise($("#mise"), { cle: "crash-mise", defaut: 10 });
const toile = $("#toile"), ctx = toile.getContext("2d");
const autoInput = $("#auto");
autoInput.value = memoire.lire("crash-auto") || "";

let phase = "attente";          // attente | vol | fini
let t0 = 0, mise = 0, finVol = null, resultat = null, occupe = false;
let etoiles = Array.from({ length: 70 }, () => [Math.random(), Math.random(), Math.random() * 1.5 + .3]);

const multAt = t => Math.floor(Math.exp(VITESSE * t) * 100) / 100;
const fmtMult = m => m.toFixed(2).replace(".", ",") + "×";

function redimensionner() {
  const r = toile.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  toile.width = r.width * dpr;
  toile.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function dessiner() {
  const W = toile.clientWidth, H = toile.clientHeight;
  ctx.clearRect(0, 0, W, H);
  const t = phase === "vol" ? (performance.now() - t0) / 1000 : (finVol ?? 0);
  const m = phase === "fini" && resultat ? Math.max(resultat.crash, 1) : multAt(t);

  // étoiles qui défilent pendant le vol
  ctx.fillStyle = "rgba(255,255,255,.6)";
  for (const e of etoiles) {
    const x = ((e[0] * W - t * 30 * e[2]) % W + W) % W;
    ctx.globalAlpha = .25 + e[2] / 3;
    ctx.fillRect(x, e[1] * H, e[2], e[2]);
  }
  ctx.globalAlpha = 1;

  // repère
  const g = 50, d = 20, haut = 70, bas = 34;
  const tMax = Math.max(10, t * 1.15), mMax = Math.max(2, m * 1.15);
  const X = s => g + (s / tMax) * (W - g - d);
  const Y = v => H - bas - ((v - 1) / (mMax - 1)) * (H - bas - haut);
  ctx.strokeStyle = "rgba(255,255,255,.08)";
  ctx.fillStyle = "rgba(255,255,255,.45)";
  ctx.font = "600 12px Poppins, sans-serif";
  ctx.lineWidth = 1;
  const pasM = mMax > 20 ? Math.ceil(mMax / 5 / 5) * 5 : mMax > 5 ? 1 : .5;
  for (let v = 1; v <= mMax; v += pasM) {
    ctx.beginPath(); ctx.moveTo(g, Y(v)); ctx.lineTo(W - d, Y(v)); ctx.stroke();
    ctx.fillText(v.toFixed(v % 1 ? 1 : 0) + "×", 8, Y(v) + 4);
  }
  const pasT = tMax > 40 ? 10 : 5;
  for (let s = 0; s <= tMax; s += pasT) ctx.fillText(s + "s", X(s) - 6, H - 12);

  if (phase === "attente" && !resultat) return;

  // courbe
  const fin = phase === "fini" && resultat ? Math.log(Math.max(resultat.crash, 1)) / VITESSE : t;
  const explose = phase === "fini" && resultat && !resultat.encaisse;
  const couleur = explose ? "#ff4d6d" : resultat?.encaisse ? "#2ee59d" : "#22e4ff";
  ctx.beginPath();
  ctx.moveTo(X(0), Y(1));
  const n = 80;
  for (let i = 1; i <= n; i++) { const s = fin * i / n; ctx.lineTo(X(s), Y(Math.exp(VITESSE * s))); }
  const grad = ctx.createLinearGradient(0, haut, 0, H);
  grad.addColorStop(0, couleur + "55"); grad.addColorStop(1, couleur + "00");
  ctx.lineTo(X(fin), H - bas); ctx.lineTo(X(0), H - bas); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath(); ctx.moveTo(X(0), Y(1));
  for (let i = 1; i <= n; i++) { const s = fin * i / n; ctx.lineTo(X(s), Y(Math.exp(VITESSE * s))); }
  ctx.strokeStyle = couleur; ctx.lineWidth = 4; ctx.shadowColor = couleur; ctx.shadowBlur = 16;
  ctx.stroke(); ctx.shadowBlur = 0;

  // la fusée (ou l'explosion) au bout de la courbe
  const px = X(fin), py = Y(Math.exp(VITESSE * fin));
  const angle = Math.atan2(Y(Math.exp(VITESSE * fin)) - Y(Math.exp(VITESSE * Math.max(0, fin - .3))), X(fin) - X(Math.max(0, fin - .3)));
  ctx.save();
  ctx.translate(px, py);
  ctx.font = "38px 'Segoe UI Emoji', 'Apple Color Emoji', sans-serif";
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (explose) {
    const k = 1 + Math.min(.6, (performance.now() - finExplosion) / 600);
    ctx.scale(k, k); ctx.fillText("💥", 0, 0);
  } else {
    ctx.rotate(angle + Math.PI / 4);
    ctx.fillText("🚀", 0, 0);
  }
  ctx.restore();
}
let finExplosion = 0;

function boucle() {
  dessiner();
  if (phase === "vol") {
    const m = multAt((performance.now() - t0) / 1000);
    $("#mult").innerHTML = `${fmtMult(m)}<small>en vol…</small>`;
    $("#potentiel").textContent = fmt(Math.floor(mise * m));
    $("#jouer").textContent = `ENCAISSER ${fmt(Math.floor(mise * m))}`;
  }
  requestAnimationFrame(boucle);
}

function majHistorique(h) {
  $("#hist").innerHTML = h.map(c => `<span class="pastille-h ${c < 2 ? "bas" : c < 10 ? "moyen" : "haut"}">${fmtMult(c)}</span>`).join("");
}

function decoller(ecoule, m) {
  phase = "vol"; resultat = null; finVol = null;
  mise = m;
  t0 = performance.now() - ecoule * 1000;
  $("#mult").className = "crash-mult";
  $("#jouer").classList.add("encaisser");
  champ.desactiver(true); autoInput.disabled = true;
  sons.lancer();
  suivre();
}

async function suivre() {
  while (phase === "vol") {
    await pause(220);
    if (phase !== "vol") return;
    try {
      const r = await API("/api/crash/suivi");
      if (r.etat === "fini") terminer(r);
    } catch (e) { /* réseau : on réessaie */ }
  }
}

function terminer(r) {
  if (phase !== "vol") return;
  phase = "fini";
  resultat = r;
  finVol = Math.log(Math.max(r.crash, 1)) / VITESSE;
  finExplosion = performance.now();
  $("#jouer").classList.remove("encaisser");
  $("#jouer").textContent = "MISER";
  champ.desactiver(false); autoInput.disabled = false;
  majHistorique(r.historique);
  Casino.majSolde(r.credits);
  const el = $("#mult");
  if (r.encaisse) {
    el.className = "crash-mult encaisse";
    el.innerHTML = `+${fmt(r.gain)}<small>encaissé à ${fmtMult(r.encaisse)} · explosion à ${fmtMult(r.crash)}</small>`;
    sons.gain();
  } else {
    el.className = "crash-mult explose";
    el.innerHTML = `${fmtMult(r.crash)}<small>BOUM ! La fusée a explosé</small>`;
    sons.fin();
    sons.note(90, 0, .6, "sawtooth", .2, .3);
  }
  $("#potentiel").textContent = "—";
}

async function jouer() {
  if (occupe) return;
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  occupe = true;
  try {
    if (phase === "vol") {
      const r = await API("/api/crash/encaisser", {});
      if (r.etat === "fini") terminer(r);
    } else {
      const auto = autoInput.value ? Math.round(+autoInput.value * 100) / 100 : null;
      memoire.ecrire("crash-auto", autoInput.value);
      const m = champ.valeur;
      const r = await API("/api/crash/lancer", { mise: m, auto });
      Casino.ajusterSolde(-m);
      if (r.etat === "fini") { phase = "vol"; t0 = performance.now(); mise = m; terminer(r); }
      else decoller(r.ecoule, m);
    }
  } catch (e) { toast(e.message); }
  occupe = false;
}

$("#jouer").onclick = jouer;
document.addEventListener("keydown", e => {
  if (e.code === "Space" && !e.target.closest("input")) { e.preventDefault(); jouer(); }
});
window.addEventListener("resize", redimensionner);

(async () => {
  redimensionner();
  boucle();
  const j = await Casino.init();
  if (!j) { Casino.ouvrirConnexion("inscription"); return; }
  const r = await API("/api/crash/suivi");
  majHistorique(r.historique || []);
  if (r.etat === "en_cours") decoller(r.ecoule, r.mise);
})();

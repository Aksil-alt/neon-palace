// Plinko — le chemin de la bille (gauche/droite à chaque rangée) est tiré par le serveur.

const champ = champMise($("#mise"), { cle: "plinko-mise", defaut: 10 });
const toile = $("#toile"), ctx = toile.getContext("2d");
const W = 760, H = 700, MAX_BILLES = 15, DUREE_RANGEE = 115;

let infos, risque = memoire.lire("plinko-risque") || "moyen";
let billes = [], flashs = {}, casesAnim = {}, nbAffiche = 0;

// géométrie
let R, S, HAUT, PAS_Y, Y_CASES;
function geometrie() {
  R = infos.rangees;
  S = (W - 40) / (R + 2);
  PAS_Y = (H - 150) / R;
  HAUT = 60;
  Y_CASES = HAUT + R * PAS_Y + 10;
}
const xPicot = (r, j) => W / 2 + (j - (r + 2) / 2) * S;
const yRangee = r => HAUT + r * PAS_Y;
const xApres = (k, r) => W / 2 + (k - (r + 1) / 2) * S;   // position après la rangée r avec k rebonds à droite

function couleurCase(i) {
  const n = infos.rangees, d = Math.abs(i - n / 2) / (n / 2);       // 0 au centre, 1 aux bords
  const h = 50 - 50 * d;                                            // jaune -> rouge
  return `hsl(${h}, 100%, ${55 - d * 5}%)`;
}

function dessiner(t) {
  ctx.clearRect(0, 0, W, H);
  // picots
  for (let r = 0; r < R; r++)
    for (let j = 0; j < r + 3; j++) {
      const cle = r + "-" + j, f = flashs[cle] && t - flashs[cle] < 250 ? 1 - (t - flashs[cle]) / 250 : 0;
      ctx.beginPath();
      ctx.arc(xPicot(r, j), yRangee(r), 5 + f * 3, 0, Math.PI * 2);
      ctx.fillStyle = f ? `rgba(255,${200 + 55 * f},${120 + 135 * f},1)` : "#d9d2ff";
      ctx.shadowColor = "#b48cff"; ctx.shadowBlur = f ? 18 : 6;
      ctx.fill();
    }
  ctx.shadowBlur = 0;
  // cases
  const table = infos.tables[risque];
  table.forEach((m, i) => {
    const x = W / 2 + (i - R / 2) * S, a = casesAnim[i] && t - casesAnim[i] < 350 ? Math.sin((t - casesAnim[i]) / 350 * Math.PI) : 0;
    const w = S - 6, h = 34, y = Y_CASES + a * 10;
    ctx.fillStyle = couleurCase(i);
    ctx.shadowColor = couleurCase(i); ctx.shadowBlur = a ? 25 : 8;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(0,0,0,.25)";
    ctx.fillRect(x - w / 2, y + h - 5, w, 5);
    ctx.fillStyle = "#2a0a00";
    ctx.font = `800 ${m >= 100 ? 12 : 13}px Poppins, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(m).replace(".", ",") + "×", x, y + h / 2 - 1);
  });
  // billes
  for (const b of billes) {
    const p = (t - b.debut) / DUREE_RANGEE;
    let x, y;
    if (p < 0) { x = W / 2; y = HAUT - 40; }
    else {
      const r = Math.min(Math.floor(p), R), q = Math.min(1, p - r);
      const x0 = r === 0 ? W / 2 : xApres(b.k[r - 1], r - 1), y0 = yRangee(r) - 13;
      if (r >= R) { x = xApres(b.k[R - 1], R - 1); y = Math.min(Y_CASES + 12, y0 + (p - R) * 40); }
      else {
        if (!b.touche[r]) { b.touche[r] = true; flashs[r + "-" + (b.k[r] - b.chemin[r] + 1)] = t; sons.note(1300 + r * 50 + Math.random() * 100, 0, .03, "sine", .03); }
        const x1 = xApres(b.k[r], r), y1 = yRangee(r + 1) - 13;
        x = x0 + (x1 - x0) * q;
        y = y0 + (y1 - y0) * q * q - Math.sin(q * Math.PI) * PAS_Y * .35;
      }
    }
    const g = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, 10);
    g.addColorStop(0, "#fff"); g.addColorStop(1, "#ff2e93");
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.shadowColor = "#ff2e93"; ctx.shadowBlur = 14; ctx.fill(); ctx.shadowBlur = 0;
    if (p >= R + .3 && !b.arrivee) arriver(b, t);
  }
  billes = billes.filter(b => !b.arrivee);
  if (billes.length !== nbAffiche) {
    nbAffiche = billes.length;
    $("#en-vol").textContent = nbAffiche;
    majRisque();
  }
  requestAnimationFrame(dessiner);
}

function arriver(b, t) {
  b.arrivee = true;
  casesAnim[b.r.case] = t;
  Casino.ajusterSolde(b.r.gain);
  if (b.r.mult >= 10) sons.gros(); else if (b.r.mult >= 1) sons.gain(); else sons.note(300, 0, .2, "triangle", .1);
  const d = document.createElement("span");
  d.className = "pastille-h";
  d.style.background = couleurCase(b.r.case);
  d.textContent = String(b.r.mult).replace(".", ",") + "×";
  $("#derniers").prepend(d);
  while ($("#derniers").children.length > 6) $("#derniers").lastChild.remove();
  majRisque();
}

let envoi = Promise.resolve();
function lacher() {
  if (!Casino.joueur) { Casino.ouvrirConnexion("inscription"); return; }
  if (billes.length >= MAX_BILLES) return;
  const mise = champ.valeur;
  // les requêtes partent les unes après les autres (le solde reste exact)
  envoi = envoi.then(async () => {
    try {
      const r = await API("/api/plinko/lacher", { mise, risque });
      Casino.ajusterSolde(-mise);
      sons.clic();
      const k = [];
      r.chemin.reduce((s, d, i) => (k[i] = s + d), 0);
      billes.push({ r, chemin: r.chemin, k, debut: performance.now(), touche: [] });
      majRisque();
    } catch (e) { toast(e.message); }
  });
}

function majRisque() {
  $$("#risque button").forEach(b => {
    b.classList.toggle("actif", b.dataset.r === risque);
    b.disabled = billes.length > 0 && b.dataset.r !== risque;
  });
}

$("#lacher").onclick = lacher;
$$("#risque button").forEach(b => b.onclick = () => {
  if (billes.length) return;
  risque = b.dataset.r;
  memoire.ecrire("plinko-risque", risque);
  sons.clic();
  majRisque();
});
document.addEventListener("keydown", e => {
  if (e.code === "Space" && !e.target.closest("input")) { e.preventDefault(); lacher(); }
});

(async () => {
  infos = await API("/api/plinko/infos");
  if (!infos.tables[risque]) risque = "moyen";
  geometrie();
  majRisque();
  requestAnimationFrame(dessiner);
  const j = await Casino.init();
  if (!j) Casino.ouvrirConnexion("inscription");
})();
